package io.github.sparkcyf.voicesipagent.telephony

import android.telecom.TelecomManager

/**
 * Default-dialer hangup for a call [Call.disconnect] does not stop.
 * endCall() is hidden from newer SDKs and still present on Android 11, so it is invoked by reflection.
 */
internal object TelecomEndCall {
    fun endForeground(telecom: TelecomManager): Boolean {
        val method = TelecomManager::class.java.methods.firstOrNull { it.name == "endCall" && it.parameterCount == 0 }
            ?: TelecomManager::class.java.declaredMethods.firstOrNull { it.name == "endCall" && it.parameterCount == 0 }
                ?.apply { isAccessible = true }
            ?: return false
        val result = runCatching { method.invoke(telecom) }.getOrNull() ?: return false
        return result as? Boolean ?: true
    }
}
