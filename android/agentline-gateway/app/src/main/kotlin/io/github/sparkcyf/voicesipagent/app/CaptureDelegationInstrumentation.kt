package io.github.sparkcyf.voicesipagent.app

import android.annotation.SuppressLint
import android.app.Instrumentation
import android.app.UiAutomation
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Bundle
import io.github.sparkcyf.voicesipagent.privileged.shell.InProcessCallAudio

/**
 * Lends shell's CAPTURE_AUDIO_OUTPUT and MODIFY_PHONE_STATE to the gateway process so the call audio
 * tap can run in the app (see [InProcessCallAudio]). Start it once per boot, after Shizuku:
 *
 *   adb shell "setsid nohup am instrument -w <applicationId>/io.github.sparkcyf.voicesipagent.app.CaptureDelegationInstrumentation >/dev/null 2>&1 </dev/null &"
 *
 * `am instrument` restarts the gateway process; this instrumentation then hosts the normal gateway
 * (Application.onCreate starts it as usual) and never finishes, keeping the delegation alive.
 * RECORD_AUDIO stays the app's own runtime permission, so its app-op is evaluated against the app's
 * microphone foreground service instead of the shell UID.
 */
class CaptureDelegationInstrumentation : Instrumentation() {
    override fun onCreate(arguments: Bundle?) {
        super.onCreate(arguments)
        running = true
        start()
    }

    override fun onStart() {
        running = true
        val adopted = runCatching {
            uiAutomation(UiAutomation.FLAG_DONT_SUPPRESS_ACCESSIBILITY_SERVICES)
                .adoptShellPermissionIdentity(*DELEGATED)
        }
        val ctx = targetContext
        AppLog.i("capture delegation: adopt=${adopted.exceptionOrNull()?.message ?: "ok"} " +
            "app_capture=${InProcessCallAudio.available(ctx)} missing=${InProcessCallAudio.missing(ctx)}")
        GatewayService.start(ctx)
        // Prime the audio server's permission cache once the microphone service is up, so the first
        // real call does not pay the lookup (and fails loudly here instead of during a call).
        for (attempt in 1..15) {
            Thread.sleep(1000)
            if (warmUp(attempt)) break
        }
        while (true) {
            try { Thread.sleep(Long.MAX_VALUE) } catch (_: InterruptedException) { return }
        }
    }

    private fun uiAutomation(flags: Int): UiAutomation = getUiAutomation(flags)

    @SuppressLint("MissingPermission")
    private fun warmUp(attempt: Int): Boolean {
        if (!InProcessCallAudio.available(targetContext)) return false
        val rec = runCatching {
            AudioRecord(MediaRecorder.AudioSource.VOICE_DOWNLINK, 8000, AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT, 3200)
        }.getOrNull()
        val ok = rec?.state == AudioRecord.STATE_INITIALIZED
        rec?.release()
        AppLog.i("capture delegation warm-up #$attempt: voice-downlink record ${if (ok) "ok" else "not initialized"}")
        return ok
    }

    companion object {
        val DELEGATED = arrayOf("android.permission.CAPTURE_AUDIO_OUTPUT", "android.permission.MODIFY_PHONE_STATE")

        /** True in the process `am instrument` started. Another instrumentation start would kill it and drop SIP. */
        @Volatile var running: Boolean = false
            private set
    }
}
