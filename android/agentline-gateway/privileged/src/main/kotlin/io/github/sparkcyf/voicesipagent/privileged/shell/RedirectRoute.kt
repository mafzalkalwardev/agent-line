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
}
