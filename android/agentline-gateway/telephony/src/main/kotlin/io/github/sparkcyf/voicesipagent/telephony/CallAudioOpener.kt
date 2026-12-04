package io.github.sparkcyf.voicesipagent.telephony

import io.github.sparkcyf.voicesipagent.voice.MediaPort

/** An open cellular audio tap. */
interface CallAudioHandle {
    val port: MediaPort
    /**
     * True when this tap injects through call redirection. The Telecom microphone mute is then
     * released after open: on some vendor builds (Samsung, Xiaomi) that mute also silences the
     * injected uplink. Direct taps keep the mute.
     */
    val keepsMicrophoneLive: Boolean get() = false
    /** Called on main: release local media promptly and defer remote cleanup without waiting for IPC. */
    fun close()
}

/**
 * Supplies cellular call audio once a call is ACTIVE. Implemented by the privileged (Shizuku)
 * layer; kept as an interface so telephony has no dependency on how audio is obtained.
 */
fun interface CallAudioOpener {
    /** Throws if audio is unavailable; [onLost] fires if the tap dies mid-call. */
    fun open(onLost: (String) -> Unit): CallAudioHandle
}
