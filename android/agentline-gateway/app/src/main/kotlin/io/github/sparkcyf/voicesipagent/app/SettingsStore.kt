package io.github.sparkcyf.voicesipagent.app

import android.content.Context
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import com.induswebagency.agentline.AudioMethodPlan
import io.github.sparkcyf.voicesipagent.gateway.BusyPolicy
import io.github.sparkcyf.voicesipagent.pjsua2.TlsCertificates
import io.github.sparkcyf.voicesipagent.privileged.AudioMethod
import io.github.sparkcyf.voicesipagent.privileged.CallAccess
import io.github.sparkcyf.voicesipagent.telephony.DefaultSim
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

data class GatewaySettings(
    /** Master switch; call cleanup and default-dialer restoration may finish later. */
    val takeover: Boolean = true,
    /** Retain the role on switch-off instead of returning to the saved dialer. */
    val keepDefaultDialer: Boolean = false,
    /** Mute local call output while bridged. Telecom manages microphone mute independently. */
    val muteEarpiece: Boolean = true,
    val server: String = "",
    val port: Int = 5060,
    /** udp | tcp | tls; the built-in stack only supports udp. */
    val sipTransport: String = "udp",
    /** off | optional | mandatory SDES-SRTP (pjsua2 over TLS only). */
    val srtp: String = "optional",
    /** TLS only: verify the PBX certificate. Off accepts any certificate (pjsua2). */
    val tlsVerify: Boolean = true,
    /** TLS only: PEM bundle trusted instead of the Android system CAs; empty = system CAs (pjsua2). */
    val tlsCa: String = "",
    /** pjsip info-level logging (development); errors/warnings are always logged. */
    val sipDebugLog: Boolean = false,
    /** Keep the SIP account unregistered while the cellular side is not ready, so the PBX can fail over. */
    val holdSipWhenNotReady: Boolean = true,
    val username: String = "",
    val password: String = "",
    val domain: String = "",
    val localSipPort: Int = 5062,
    /** SIP extension / DID that receives cellular inbound calls; blank = the SIP username (trunk DID). */
    val inboundTarget: String = "",
    /** Comma-separated; empty = any number may be dialed out. */
    val allowedPrefixes: String = "",
    val busyPolicy: BusyPolicy = BusyPolicy.REJECT,
    val audioMethod: Int = AudioMethod.AUTO,
    /** Set only when the user picks a method. Invite provisioning does not set this. */
    val audioMethodExplicit: Boolean = false,
    /** True only when the user picked the method in the UI, over adb, or in a settings file. */
    val audioMethodChosen: Boolean = false,
    val callAccess: Int = CallAccess.AUTO,
    /** Which SIP implementation backs the PBX side. */
    val sipStack: SipStack = SipStack.PJSUA2,
    /** Outbound SIM for PBX calls without X-VSA-SIMSLOT; see [DefaultSim]. */
    val defaultSimSlot: Int = DefaultSim.SYSTEM,
    /** SIM slots whose incoming calls stay with the phone app; new SIMs are taken over. */
    val inboundExcludedSlots: Set<Int> = emptySet(),
) {
    val sipConfigured: Boolean get() = server.isNotBlank() && username.isNotBlank() && password.isNotEmpty()

    override fun toString() =
        "GatewaySettings(takeover=$takeover muteEarpiece=$muteEarpiece stack=$sipStack server=$server:$port/$sipTransport srtp=$srtp tlsVerify=$tlsVerify tlsCa=${TlsCertificates.label(tlsCa)} holdSip=$holdSipWhenNotReady user=$username target=$inboundTarget audio=${AudioMethodPlan.name(audioMethod)} chosen=$audioMethodChosen)"
}

data class LineIdentity(val slot: Int = 0, val label: String = "", val simNumber: String = "")

enum class SipStack(val id: String) {
    /** The hand-written Kotlin stack in :sip. */
    BUILTIN("builtin"),

    /** pjsip's pjsua2 via :sip-pjsua2. */
    PJSUA2("pjsua2"),
    ;

    companion object {
        fun of(id: String?): SipStack? = entries.firstOrNull { it.id == id }
    }
}

/** SharedPreferences, with the SIP password sealed by an Android Keystore AES-GCM key. */
class SettingsStore(context: Context) {
    private val prefs = context.getSharedPreferences("gateway", Context.MODE_PRIVATE)

    fun load(): GatewaySettings {
        val audio = loadAudioChoice()
        return GatewaySettings(
        takeover = prefs.getBoolean("takeover", true),
        keepDefaultDialer = prefs.getBoolean("keep_default_dialer", false),
        muteEarpiece = prefs.getBoolean("mute_earpiece", true),
        server = prefs.getString("server", "")!!,
        port = prefs.getInt("port", 5060),
        sipTransport = prefs.getString("sip_transport", "udp")!!,
        srtp = prefs.getString("srtp", "optional")!!,
        tlsVerify = prefs.getBoolean("tls_verify", true),
        tlsCa = prefs.getString("tls_ca", "")!!,
        sipDebugLog = prefs.getBoolean("sip_debug_log", false),
        holdSipWhenNotReady = prefs.getBoolean("hold_sip_when_not_ready", true),
        username = prefs.getString("username", "")!!,
        password = prefs.getString("password_sealed", null)?.let(::unseal).orEmpty(),
        domain = prefs.getString("domain", "")!!,
        localSipPort = prefs.getInt("local_sip_port", 5062),
        inboundTarget = prefs.getString("inbound_target", "")!!,
        allowedPrefixes = prefs.getString("allowed_prefixes", "")!!,
        busyPolicy = runCatching { BusyPolicy.valueOf(prefs.getString("busy_policy", "REJECT")!!) }.getOrDefault(BusyPolicy.REJECT),
        audioMethod = audio.method,
        audioMethodExplicit = audio.explicit,
        audioMethodChosen = audio.chosen,
        callAccess = prefs.getInt("call_access", CallAccess.AUTO).takeIf { it in 0..2 } ?: CallAccess.AUTO,
        sipStack = SipStack.of(prefs.getString("sip_stack", null)) ?: SipStack.PJSUA2,
        defaultSimSlot = prefs.getInt("default_sim_slot", DefaultSim.SYSTEM).takeIf(DefaultSim::isValid) ?: DefaultSim.SYSTEM,
        inboundExcludedSlots = prefs.getString("inbound_excluded_slots", "")!!.split(',')
            .mapNotNull { it.trim().toIntOrNull()?.takeIf { slot -> slot >= 0 } }.toSet(),
        )
    }

    private data class AudioChoice(val method: Int, val explicit: Boolean, val chosen: Boolean)

    /**
     * Direct saved by invite provisioning, including the 1.0.7 explicit flag, becomes automatic.
     * A method the user picked keeps its value.
     */
    private fun loadAudioChoice(): AudioChoice {
        val stored = prefs.getInt("audio_method", AudioMethod.AUTO).takeIf { it in 0..2 } ?: AudioMethod.AUTO
        val userChose = prefs.contains(AUDIO_METHOD_CHOSEN) && prefs.getBoolean(AUDIO_METHOD_CHOSEN, false)
        val (method, explicit) = AudioMethodPlan.migratedAudioMethod(stored, userChose)
        val chosen = userChose && method == stored
        if (method != stored || prefs.getBoolean("audio_method_explicit", false) != explicit ||
            prefs.getBoolean(AUDIO_METHOD_CHOSEN, false) != chosen) {
            prefs.edit()
                .putInt("audio_method", method)
                .putBoolean("audio_method_explicit", explicit)
                .putBoolean(AUDIO_METHOD_CHOSEN, chosen)
                .apply()
        }
        return AudioChoice(method, explicit, chosen)
    }

    /** Returns the method to persist after this fallback, once the same fallback has worked twice. */
    fun recordAudioFallback(failedMethod: Int, workedMethod: Int): Int? {
        val previous = AudioMethodPlan.FailureStreak(
            prefs.getInt(AUDIO_FAIL_METHOD, -1),
            prefs.getInt(AUDIO_FAIL_WORKED, -1),
            prefs.getInt(AUDIO_FAIL_COUNT, 0),
        )
        val (streak, switched) = AudioMethodPlan.noteWorkingFallback(previous, failedMethod, workedMethod)
        prefs.edit()
            .putInt(AUDIO_FAIL_METHOD, streak.failedMethod)
            .putInt(AUDIO_FAIL_WORKED, streak.workedMethod)
            .putInt(AUDIO_FAIL_COUNT, if (switched != null) 0 else streak.count)
            .apply()
        return switched
    }

    fun save(s: GatewaySettings) {
        prefs.edit()
            .putBoolean("takeover", s.takeover)
            .putBoolean("keep_default_dialer", s.keepDefaultDialer)
            .putBoolean("mute_earpiece", s.muteEarpiece)
            .putString("server", s.server.trim())
            .putInt("port", s.port)
            .putString("sip_transport", s.sipTransport.trim().lowercase())
            .putString("srtp", s.srtp.trim().lowercase())
            .putBoolean("tls_verify", s.tlsVerify)
            .putString("tls_ca", s.tlsCa)
            .putBoolean("sip_debug_log", s.sipDebugLog)
            .putBoolean("hold_sip_when_not_ready", s.holdSipWhenNotReady)
            .putString("username", s.username.trim())
            .putString("password_sealed", seal(s.password))
            .putString("domain", s.domain.trim())
            .putInt("local_sip_port", s.localSipPort)
            .putString("inbound_target", s.inboundTarget.trim())
            .putString("allowed_prefixes", s.allowedPrefixes.trim())
            .putString("busy_policy", s.busyPolicy.name)
            .putInt("audio_method", s.audioMethod)
            .putBoolean("audio_method_explicit", s.audioMethodExplicit)
            .putBoolean(AUDIO_METHOD_CHOSEN, s.audioMethodChosen)
            .putInt("call_access", s.callAccess)
            .putString("sip_stack", s.sipStack.id)
            .putInt("default_sim_slot", s.defaultSimSlot)
            .putString("inbound_excluded_slots", s.inboundExcludedSlots.sorted().joinToString(","))
            .apply()
    }

    /**
     * Voice-call stream mute stopped direct call capture on this build. Kept apart from
     * [GatewaySettings]: it is an observation, keyed by the build fingerprint so OS updates retest.
     */
    fun directMuteIncompatible(): Boolean = prefs.getString(DIRECT_MUTE_INCOMPATIBLE, null) == Build.FINGERPRINT

    fun setDirectMuteIncompatible(on: Boolean) {
        prefs.edit().apply {
            if (on) putString(DIRECT_MUTE_INCOMPATIBLE, Build.FINGERPRINT) else remove(DIRECT_MUTE_INCOMPATIBLE)
        }.apply()
    }

    fun loadLine(): LineIdentity = LineIdentity(
        slot = prefs.getInt("line_slot", 0),
        label = prefs.getString("line_label", "")!!,
        simNumber = prefs.getString("line_sim", "")!!,
    )

    fun saveLine(id: LineIdentity) {
        prefs.edit()
            .putInt("line_slot", id.slot)
            .putString("line_label", id.label)
            .putString("line_sim", id.simNumber)
            .apply()
    }

    fun loadLastCall(): Pair<Long, String>? {
        val at = prefs.getLong("last_call_at", 0L)
        if (at == 0L) return null
        return at to (prefs.getString("last_call_summary", "") ?: "")
    }

    fun noteLastCall(atMs: Long, summary: String) {
        prefs.edit().putLong("last_call_at", atMs).putString("last_call_summary", summary.take(160)).apply()
    }

    fun lastCaptureRestartMs(): Long = prefs.getLong("capture_restart_at", 0L)

    fun captureRestartAttempt(): Int = prefs.getInt("capture_restart_attempt", 0)

    /**
     * Persists the restart before `am instrument` kills the process. [commit] is required:
     * [android.content.SharedPreferences.Editor.apply] can still be queued when the process dies,
     * and the next process would restart capture again immediately.
     */
    fun noteCaptureRestart(atMs: Long, attempt: Int): Boolean =
        prefs.edit()
            .putLong("capture_restart_at", atMs)
            .putInt("capture_restart_attempt", attempt.coerceAtLeast(1))
            .commit()

    fun clearCaptureRestarts() {
        prefs.edit().remove("capture_restart_at").putInt("capture_restart_attempt", 0).apply()
    }

    /** Portal HTTPS port from provisioning. Null means 443. Not a SIP port. */
    fun portalHttpsPort(): Int? = prefs.getInt("portal_https_port", 0).takeIf { it in 1..65535 && it != 443 }

    fun savePortalHttpsPort(port: Int?) {
        prefs.edit().apply {
            if (port == null || port == 443 || port !in 1..65535) remove("portal_https_port") else putInt("portal_https_port", port)
        }.apply()
    }

    private fun key(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(KEY_ALIAS, null) as? SecretKey)?.let { return it }
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        gen.init(
            KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .build(),
        )
        return gen.generateKey()
    }

    private fun seal(plain: String): String {
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.ENCRYPT_MODE, key())
        val out = c.iv + c.doFinal(plain.toByteArray())
        return Base64.encodeToString(out, Base64.NO_WRAP)
    }

    private fun unseal(sealed: String): String? = try {
        val raw = Base64.decode(sealed, Base64.NO_WRAP)
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, raw, 0, 12))
        String(c.doFinal(raw, 12, raw.size - 12))
    } catch (e: Exception) {
        AppLog.w("stored SIP password unreadable; re-enter it", e)
        null
    }

    companion object {
        private const val KEY_ALIAS = "sip-password"
        private const val DIRECT_MUTE_INCOMPATIBLE = "direct_mute_incompatible_build"
        private const val AUDIO_METHOD_CHOSEN = "audio_method_chosen"
        private const val AUDIO_FAIL_METHOD = "audio_fail_method"
        private const val AUDIO_FAIL_WORKED = "audio_fail_worked"
        private const val AUDIO_FAIL_COUNT = "audio_fail_count"
    }
}
