package com.induswebagency.agentline

/**
 * Why SIP should stay unregistered.
 *
 * Shizuku and call-audio capture are not reasons. The phone can register and ring while capture
 * is degraded. A missing dialer role, or audio that the helper reported as unavailable, still holds
 * registration so the PBX can fail over.
 */
fun cellularProblemBlockingSip(
    gatewayRunning: Boolean,
    dialerChangeRunning: Boolean,
    helperDown: Boolean,
    accessProblem: String?,
    audioReady: Boolean,
    audioDetail: String,
): String? = when {
    dialerChangeRunning -> "Changing the default dialer"
    !gatewayRunning -> "Gateway service not running"
    accessProblem != null && !(helperDown && helperOwnedAccessProblem(accessProblem)) -> accessProblem
    !audioReady && !helperDown -> "Selected call audio unavailable: $audioDetail"
    else -> null
}

/**
 * Companion setup is reported by the privileged helper. While that helper is down, those messages
 * must not keep SIP unregistered. A missing dialer role is not one of them.
 */
fun helperOwnedAccessProblem(problem: String): Boolean =
    problem.startsWith("Companion") && !problem.contains("Android 11")
