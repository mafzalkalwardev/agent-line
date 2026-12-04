package io.github.sparkcyf.voicesipagent.privileged.shell

import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.ParcelFileDescriptor

/**
 * Runs the call audio tap inside the gateway app process instead of the Shizuku helper.
 *
 * Some vendor builds (seen on Transsion/Infinix Android 11) only allow RECORD_AUDIO for a UID that
 * holds the foreground-microphone process capability, even when the app-op mode is "allow". The
 * Shizuku helper runs as uid 2000 without an Android process record, so it never gets that capability
 * and every AudioRecord fails with "Cannot create AudioRecord". The gateway app does get it from its
 * microphone-type foreground service, so the tap can run here when the app also holds
 * CAPTURE_AUDIO_OUTPUT and MODIFY_PHONE_STATE, which shell can delegate to an instrumentation started
 * from adb (see CaptureDelegationInstrumentation). Without those grants [isAvailable] is false and the
 * Shizuku helper path is used as before.
 */
class InProcessCallAudio(private val ctx: Context) {
    private var tap: CallAudioTap? = null

    fun isAvailable(): Boolean = available(ctx)

    /** True only when this process itself holds call-redirection grants. The helper often does when the app does not. */
    fun canRedirect(): Boolean = runCatching { AudioCapabilities.inspect(ctx).redirect }.getOrDefault(false)

    val isOpen: Boolean @Synchronized get() = tap?.isOpen == true

    /** Opens the tap and returns the app's end of the PCM socket pair. */
    @Synchronized
    fun open(method: Int, sampleRate: Int): ParcelFileDescriptor {
        close()
        val t = CallAudioTap(ctx, method, sampleRate, NoHooks)
        val pfd = t.open()
        tap = t
        return pfd
    }

    val usedMethod: String @Synchronized get() = tap?.usedMethod ?: "none"

    val openFailures: String @Synchronized get() = tap?.openFailures.orEmpty()

    @Synchronized
    fun stats(): String = tap?.stats() ?: ""

    /** Closes the tap; returns its final counters (empty when none was open). */
    @Synchronized
    fun close(): String {
        val t = tap ?: return ""
        tap = null
        t.close()
        return t.stats()
    }

    private object NoHooks : CallAudioTap.Hooks {
        override fun withdrawMuteForCaptureFailure(failure: String) = false
        override fun beforeBackendSwitch() {}
        override fun afterBackendSwitch(usedMethod: String) {}
        override fun onClosed() {}
    }

    companion object {
        private val REQUIRED = listOf(
            "android.permission.RECORD_AUDIO",
            "android.permission.CAPTURE_AUDIO_OUTPUT",
            "android.permission.MODIFY_PHONE_STATE",
        )

        fun available(ctx: Context): Boolean = Build.VERSION.SDK_INT >= 30 &&
            REQUIRED.all { ctx.checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED }

        fun missing(ctx: Context): List<String> =
            REQUIRED.filter { ctx.checkSelfPermission(it) != PackageManager.PERMISSION_GRANTED }
                .map { it.substringAfterLast('.') }
    }
}
