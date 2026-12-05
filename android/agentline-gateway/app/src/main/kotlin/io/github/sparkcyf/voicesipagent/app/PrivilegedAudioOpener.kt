package io.github.sparkcyf.voicesipagent.app

import android.os.Build
import android.os.ParcelFileDescriptor
import com.induswebagency.agentline.AudioMethodPlan
import com.induswebagency.agentline.RedirectDiag
import io.github.sparkcyf.voicesipagent.privileged.AudioMethod
import io.github.sparkcyf.voicesipagent.privileged.CallAudioStatus
import io.github.sparkcyf.voicesipagent.privileged.IPrivilegedService
import io.github.sparkcyf.voicesipagent.voice.AudioOpenRetry
import io.github.sparkcyf.voicesipagent.privileged.PcmSocketPort
import io.github.sparkcyf.voicesipagent.privileged.ShizukuConnector
import io.github.sparkcyf.voicesipagent.privileged.shell.InProcessCallAudio
import io.github.sparkcyf.voicesipagent.telephony.CallAudioHandle
import io.github.sparkcyf.voicesipagent.telephony.CallAudioOpener
import io.github.sparkcyf.voicesipagent.voice.PcmFormat
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import java.util.concurrent.Executor
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/** Glue: the telephony layer's audio source, backed by the Shizuku shell service. */
class PrivilegedAudioOpener(
    private val shizuku: ShizukuConnector,
    private val method: () -> Int,
    private val muteEarpiece: () -> Boolean,
    private val format: () -> PcmFormat,
    private val createPort: (ParcelFileDescriptor, PcmFormat, (String) -> Unit) -> PcmSocketPort = ::PcmSocketPort,
    private val onStatusChanged: () -> Unit = {},
    /** Per-device record that voice-call stream mute stops direct capture. */
    private val directMuteBlocked: () -> Boolean = { false },
    private val onDirectMuteIncompatible: () -> Unit = {},
    private val cleanupExecutor: Executor = audioCleanupExecutor,
    /** App-process tap, used instead of the helper when the app holds the capture grants. */
    private val inProcess: InProcessCallAudio? = null,
    /** Failed method, then the method that opened. Called when a fallback saved the call. */
    private val onFallbackWorked: (Int, Int) -> Unit = { _, _ -> },
    /** Method name and failure text. Failure is empty after a successful open. */
    private val onAudioNoted: (String, String) -> Unit = { _, _ -> },
    private val sdkInt: () -> Int = { Build.VERSION.SDK_INT },
    /** Helper health. In-process availability is filled in at open time. */
    private val routeFlags: () -> AudioMethodPlan.AudioRouteFacts = { AudioMethodPlan.AudioRouteFacts() },
    /** Lines describing the app's own view: its device list, power-save and Wi-Fi calling state. */
    private val appDiag: () -> List<String> = { emptyList() },
) : CallAudioOpener {
    private val lock = Any()
    private var generation = 0L
    private val _status = MutableStateFlow(CallAudioStatus())
    val status: StateFlow<CallAudioStatus> = _status
    /** Last backend that opened, or the configured method when opening never succeeded. */
    @Volatile var lastAudioMethod: String = ""
        private set
    /** Empty after a clean open. A fallback that saved the call still leaves the earlier failure. */
    @Volatile var lastAudioFailure: String = ""
        private set
    private var requestedMute: Boolean? = null
    private var muteCommandFailure = ""

    private fun notifyStatusChanged() { runCatching { onStatusChanged() } }

    private fun publish(value: CallAudioStatus) {
        if (_status.value == value) return
        _status.value = value
        remember(value)
        // Reporting must never break ownership of a working audio tap.
        notifyStatusChanged()
    }

    private fun remember(value: CallAudioStatus) {
        val problem = AudioMethodPlan.openProblem(value.backend, value.openFailures, value.recoveryDetail)
        when {
            // A live tap clears the admin warning. The open log still has any earlier attempt.
            value.active && value.available && value.backend.isNotBlank() -> noteAudio(value.backend, "")
            // An open that threw already recorded the configured method. Do not replace it with a stale backend.
            problem.isNotBlank() && lastAudioFailure.isBlank() -> noteAudio(value.backend.ifBlank { lastAudioMethod }, problem)
        }
    }

    private fun noteAudio(method: String, failure: String) {
        val cleanMethod = method.trim().take(80)
        if (cleanMethod.isNotEmpty()) lastAudioMethod = cleanMethod
        lastAudioFailure = failure.trim().take(240)
        runCatching { onAudioNoted(lastAudioMethod, lastAudioFailure) }
    }

    private fun methodName(method: Int) = when (method) {
        AudioMethod.LEGACY -> "direct"
        AudioMethod.OFFICIAL -> "redirection"
        else -> "auto"
    }

    fun refreshStatus() = synchronized(lock) {
        // The helper knows nothing about an app-process tap; keep the status published at open.
        if (inProcessTicket != 0L) return@synchronized
        val svc = shizuku.service ?: return@synchronized helperDisconnected()
        val previous = _status.value
        val reported = runCatching { CallAudioStatus.fromBundle(svc.callAudioStatus()) }.getOrElse {
            publish(previous.copy(available = false))
            return@synchronized
        }
        var current = reported
        if (current.active && requestedMute == true && !current.muteRequested) {
            current = current.copy(muteRequested = true, outputMute = CallAudioStatus.UNKNOWN,
                muteDetail = muteCommandFailure.ifEmpty { "Mute request could not be confirmed." })
        }
        // A replacement helper cannot restore a stream mute owned by a dead process. Keep that
        // uncertainty until Android reports it unmuted; never unmute a new user's change ourselves.
        if (previous.restorationPending && !current.active && !current.ownsOutputChange &&
            current.restoreDetail.isEmpty() && current.voiceCallStreamMuted != false) {
            current = current.copy(restorationPending = true, restoreDetail = previous.restoreDetail,
                backend = current.backend.ifEmpty { previous.backend })
        }
        if (current.directMuteIncompatible && !previous.directMuteIncompatible) {
            runCatching { onDirectMuteIncompatible() }
        }
        publish(current)
    }

    fun helperDisconnected() = synchronized(lock) {
        val previous = _status.value
        val uncertain = previous.restorationPending ||
            (previous.backend == "direct" && previous.ownsOutputChange) ||
            (previous.active && previous.muteRequested && !previous.available)
        publish(previous.copy(active = false, available = false, outputMute = CallAudioStatus.UNKNOWN,
            ownsOutputChange = false, restorationPending = uncertain,
            restoreDetail = if (uncertain) "Helper disconnected; local playback restoration could not be confirmed."
                else previous.restoreDetail))
    }

    fun retryRestoration() = synchronized(lock) {
        refreshStatus()
        if (_status.value.active || !_status.value.ownsOutputChange || !_status.value.available) return@synchronized
        runCatching { shizuku.service?.setLocalOutputMuted(false) }
        refreshStatus()
    }

    /** Confirm graceful restoration before the runtime drops the helper connection. */
    fun closeForShutdown() = synchronized(lock) {
        ++generation
        if (inProcessTicket != 0L) {
            runCatching { inProcess?.close() }
            inProcessTicket = 0L
        }
        runCatching { shizuku.service?.closeCallAudio() }
        markClosed()
        refreshStatus()
    }

    private fun markClosed() {
        requestedMute = null
        val previous = _status.value
        val uncertain = previous.restorationPending || previous.ownsOutputChange ||
            (previous.active && previous.muteRequested && !previous.available)
        publish(previous.copy(active = false, available = false, ownsOutputChange = false,
            restorationPending = uncertain,
            restoreDetail = if (uncertain) "Local playback restoration could not be confirmed." else previous.restoreDetail))
    }

    /** Generation of the open app-process tap, 0 when none. Guarded by [lock]. */
    private var inProcessTicket = 0L

    private fun openInProcess(local: InProcessCallAudio, onLost: (String) -> Unit, selectedMethod: Int): CallAudioHandle {
        val pcm = format()
        val ticket = ++generation
        // Close any helper tap left from an earlier call; the app process now owns call audio.
        runCatching { shizuku.service?.closeCallAudio() }
        val pfd = local.open(selectedMethod, pcm.sampleRate)
        inProcessTicket = ticket
        requestedMute = false
        publish(CallAudioStatus(active = true, backend = local.usedMethod, available = true, openFailures = local.openFailures))
        if (local.usedMethod.startsWith("redirection") &&
            AudioMethodPlan.fallbackCountsAsMethodFailure(local.usedMethod, local.openFailures)) {
            onFallbackWorked(selectedMethod, AudioMethod.OFFICIAL)
        }
        var constructed: PcmSocketPort? = null
        val port = try {
            createPort(pfd, pcm) { reason ->
                try { onLost(reason) } finally { notifyStatusChanged() }
            }.also { constructed = it; it.start() }
        } catch (e: Throwable) {
            runCatching { constructed?.close() }.exceptionOrNull()?.let(e::addSuppressed)
            runCatching { pfd.close() }
            runCatching { local.close() }.exceptionOrNull()?.let(e::addSuppressed)
            inProcessTicket = 0L
            markClosed()
            throw e
        }
        runCatching { AppLog.i("call audio tap opened in app process: ${local.stats()}") }
        return object : CallAudioHandle {
            private val closed = AtomicBoolean()
            override val port = port
            override val keepsMicrophoneLive = local.usedMethod.startsWith("redirection")
            override fun close() {
                if (!closed.compareAndSet(false, true)) return
                try { port.close() } finally {
                    cleanupExecutor.execute {
                        synchronized(lock) {
                            if (ticket != generation) return@synchronized
                            val stats = runCatching { local.close() }.getOrDefault("")
                            inProcessTicket = 0L
                            markClosed()
                            runCatching { AppLog.i("call audio tap closed: in=${port.framesIn} out=${port.framesOut} $stats") }
                        }
                    }
                }
            }
        }
    }

    override fun open(onLost: (String) -> Unit): CallAudioHandle = synchronized(lock) {
        val selected = method()
        val facts = routeFlags().copy(
            inProcessAvailable = inProcess?.isAvailable() == true,
            inProcessRedirect = runCatching { inProcess?.canRedirect() == true }.getOrDefault(false),
        )
        val decision = AudioMethodPlan.route(selected, sdkInt(), facts)
        val via = if (decision.useInProcess) "app" else "helper"
        val attempts = decision.attempts.joinToString(",")
        val trace = "selected=${AudioMethodPlan.name(selected)} via=$via attempts=$attempts"
        AppLog.i("call audio open $trace")
        val blocker = decision.blocker
        if (blocker != null) {
            noteAudio(methodName(selected), blocker)
            AppLog.w("call audio open blocked: $blocker")
            error("$trace: $blocker")
        }
        try {
            openWithMethod(decision.openMethod, onLost, preferInProcess = decision.useInProcess)
        } catch (e: Throwable) {
            val message = e.message.orEmpty()
            if (selected == AudioMethod.OFFICIAL && AudioMethodPlan.redirectionRequirementMissed(message)) {
                val text = AudioMethodPlan.redirectionBlocked(message, facts)
                noteAudio(methodName(selected), text)
                throw IllegalStateException("$trace: $text", e)
            }
            val alreadyTriedRedirect = message.contains("official:") || message.contains("PSTN audio interception") ||
                message.contains("CALL_AUDIO_INTERCEPTION")
            if (selected != AudioMethod.OFFICIAL && !alreadyTriedRedirect &&
                AudioOpenRetry.telephonyOutputUnavailable(message) && shizuku.service != null) {
                AppLog.w("direct call audio unavailable; trying redirection")
                try {
                    val opened = openWithMethod(AudioMethod.OFFICIAL, onLost, preferInProcess = false)
                    noteAudio(methodName(AudioMethod.OFFICIAL), message)
                    onFallbackWorked(selected, AudioMethod.OFFICIAL)
                    return@synchronized opened
                } catch (second: Throwable) {
                    val secondMessage = second.message.orEmpty()
                    val text = if (AudioMethodPlan.redirectionRequirementMissed(secondMessage)) {
                        AudioMethodPlan.redirectionBlocked(secondMessage, facts)
                    } else {
                        "$message; $secondMessage"
                    }
                    noteAudio(methodName(AudioMethod.OFFICIAL), text)
                    throw IllegalStateException("$trace: $text", second)
                }
            }
            noteAudio(methodName(selected), message)
            throw IllegalStateException("$trace: $message", e)
        }
    }

    private fun openWithMethod(selectedMethod: Int, onLost: (String) -> Unit, preferInProcess: Boolean): CallAudioHandle {
        inProcess?.takeIf { preferInProcess && it.isAvailable() }?.let { return openInProcess(it, onLost, selectedMethod) }
        val svc = shizuku.service ?: error("privileged service not connected (${shizuku.state})")
        val pcm = format()
        val suppressLocal = muteEarpiece()
        val ticket = ++generation
        // Best effort: without it the helper still recovers in-call, after a short capture gap.
        runCatching { svc.setDirectOutputMuteBlocked(suppressLocal && directMuteBlocked()) }
        val pfd = try { svc.openCallAudio(selectedMethod, pcm.sampleRate) } catch (e: Throwable) {
            refreshStatus()
            throw e
        }
        requestedMute = suppressLocal
        muteCommandFailure = ""
        // Keep the new tap pollable even when its first status transaction fails.
        publish(_status.value.copy(active = true, available = false, backend = "",
            muteRequested = suppressLocal, outputMute = CallAudioStatus.UNKNOWN, muteDetail = ""))
        var constructed: PcmSocketPort? = null
        val port = try {
            createPort(pfd, pcm) { reason ->
                // The reader thread must not make Binder calls. Runtime polling/handle close will
                // collect the helper's final restoration report.
                try { onLost(reason) } finally { notifyStatusChanged() }
            }.also { constructed = it; it.start() }
        } catch (e: Throwable) {
            runCatching { constructed?.close() }.exceptionOrNull()?.let(e::addSuppressed)
            runCatching { pfd.close() }
            runCatching { svc.closeCallAudio() }.exceptionOrNull()?.let(e::addSuppressed)
            markClosed()
            refreshStatus()
            throw e
        }
        // A diagnostic Binder transaction must never turn an open tap into an unowned resource.
        runCatching { AppLog.i("call audio tap opened: ${runCatching { svc.audioStats() }.getOrDefault("stats unavailable")}") }
        if (suppressLocal) {
            // Best effort: status/command failures must not discard working call audio.
            val result = runCatching { svc.setLocalOutputMuted(true) }.getOrElse {
                "failed: ${it.message}".also { detail -> muteCommandFailure = detail }
            }
            runCatching { AppLog.i("earpiece mute: $result") }
        }
        refreshStatus()
        if (AudioMethodPlan.needsRedirectMode(sdkInt(), _status.value.backend, suppressLocal)) {
            // Uplink injection reaches the call only in MODE_CALL_REDIRECT. Without it the desk
            // hears the caller (downlink extraction works) but the caller never hears the desk.
            // The helper enters that mode through the same path as the earpiece mute setting.
            val result = runCatching { svc.setLocalOutputMuted(true) }.getOrElse {
                "failed: ${it.message}".also { detail -> muteCommandFailure = detail }
            }
            requestedMute = true
            runCatching { AppLog.i("redirection uplink mode: $result") }
            refreshStatus()
        }
        val reported = _status.value
        val redirected = reported.backend.startsWith("redirection")
        if (redirected) {
            // Short lines: health reports keep 240 characters per log line.
            logRedirectionDiag(svc, "after mode", withApp = true)
            val diagTicket = ticket
            Thread({
                Thread.sleep(REDIRECTION_DIAG_DELAY_MS)
                if (diagTicket == generation) logRedirectionDiag(svc, "after 3s")
            }, "redirection-diag").apply { isDaemon = true }.start()
        }
        if (selectedMethod != AudioMethod.OFFICIAL && reported.backend.startsWith("redirection") &&
            AudioMethodPlan.fallbackCountsAsMethodFailure(reported.backend, reported.openFailures)) {
            onFallbackWorked(selectedMethod, AudioMethod.OFFICIAL)
        }
        return object : CallAudioHandle {
            private val closed = AtomicBoolean()
            override val port = port
            override val keepsMicrophoneLive = redirected
            override fun close() {
                if (!closed.compareAndSet(false, true)) return
                // Telecom calls close on main. Never acquire the IPC lock here: an open/status
                // transaction may already hold it while blocked in the helper or audio HAL.
                try { port.close() } finally {
                    cleanupExecutor.execute {
                        synchronized(lock) {
                            // A newer open (or shutdown) may overtake this queued close. It owns
                            // helper cleanup now; closing this socket must not close its tap.
                            if (ticket != generation) return@synchronized
                            runCatching { svc.closeCallAudio() }
                            markClosed()
                            refreshStatus()
                            runCatching {
                                AppLog.i("call audio tap closed: in=${port.framesIn} out=${port.framesOut} " +
                                    runCatching { svc.audioStats() }.getOrDefault(""))
                            }
                        }
                    }
                }
            }
        }
    }

    /**
     * Logs the helper's diagnostic sections (track device, play state, head position, mode, mic
     * mute, pin attempts, every device it can see) as short lines: health reports keep 240
     * characters per log line. The first call also logs the app's own device list and the
     * power-save and Wi-Fi calling state.
     */
    private fun logRedirectionDiag(svc: IPrivilegedService, at: String, withApp: Boolean = false) {
        runCatching {
            val lines = RedirectDiag.lines(svc.audioStats())
            if (lines.isEmpty()) AppLog.i("redirection diag $at: unavailable")
            for ((name, body) in lines) AppLog.i("redirection $name $at: $name[$body]")
        }
        if (withApp) runCatching { appDiag().forEach { AppLog.i("redirection $it") } }
    }

    companion object {
        private const val REDIRECTION_DIAG_DELAY_MS = 3_000L
        // Serialize remote closes without keeping a thread alive while the gateway is idle.
        private val audioCleanupExecutor = ThreadPoolExecutor(0, 1, 1, TimeUnit.SECONDS,
            LinkedBlockingQueue()) { task -> Thread(task, "audio-cleanup").apply { isDaemon = true } }
    }
}
