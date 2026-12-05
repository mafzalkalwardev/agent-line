package io.github.sparkcyf.voicesipagent.privileged.shell

/** Pure routing rules for the call-redirection injection track. */
internal object RedirectRoute {
    /** AudioDeviceInfo.TYPE_TELEPHONY: the call uplink (TX) when it is an output. */
    const val TYPE_TELEPHONY = 18
    private const val MAX_LISTED = 12

    /** Desk audio may be written only when the track plays into the telephony uplink. */
    fun gateOpen(routedType: Int): Boolean = routedType == TYPE_TELEPHONY

    /** Compact `type#id` list of every output seen, kept short for 240-char log lines. */
    fun describeOutputs(outputs: List<Pair<Int, Int>>): String {
        if (outputs.isEmpty()) return "none"
        val shown = outputs.take(MAX_LISTED).joinToString(",") { (type, id) -> "$type#$id" }
        return if (outputs.size > MAX_LISTED) "$shown,+${outputs.size - MAX_LISTED}" else shown
    }

    /** A device from the public list: AudioDeviceInfo type, id, output flag, hidden internal type. */
    data class Dev(val type: Int, val id: Int, val out: Boolean, val internal: Int?)

    private const val MAX_ALL = 28

    /**
     * Every device in the public list as `o18#12` (output) or `i1#3` (input). The hidden internal
     * type is appended in hex only for TYPE_UNKNOWN(0) devices, which are the interesting ones.
     */
    fun describeDevices(devices: List<Dev>): String {
        if (devices.isEmpty()) return "none"
        val shown = devices.take(MAX_ALL).joinToString(",") { d ->
            val extra = if (d.type == 0 && d.internal != null) "/x${Integer.toHexString(d.internal)}" else ""
            "${if (d.out) "o" else "i"}${d.type}#${d.id}$extra"
        }
        return if (devices.size > MAX_ALL) "$shown,+${devices.size - MAX_ALL}" else shown
    }

    /** Raw port list (internal hex type, id, output flag) including types the public list hides. */
    fun describeRaw(ports: List<Triple<Int, Int, Boolean>>): String {
        if (ports.isEmpty()) return "none"
        val shown = ports.take(MAX_ALL).joinToString(",") { (type, id, out) ->
            "${if (out) "o" else "i"}${Integer.toHexString(type)}#$id"
        }
        return if (ports.size > MAX_ALL) "$shown,+${ports.size - MAX_ALL}" else shown
    }
}
