package com.induswebagency.agentline

/** When the phone should POST health. State changes send immediately, otherwise every minute. */
fun healthDue(lastSentMs: Long, nowMs: Long, changed: Boolean, intervalMs: Long = 60_000, minGapMs: Long = 5_000): Boolean {
    if (nowMs - lastSentMs < minGapMs) return false
    return changed || nowMs - lastSentMs >= intervalMs
}

private val SECRET_LINE = Regex("(?i)(password|token|authorization|secret)\\s*[:=]|bearer\\s+\\S+")

/** Keep only the newest undelivered reports. */
fun enqueueHealth(pending: List<String>, next: String, max: Int = 3): List<String> =
    (pending + next).takeLast(max.coerceAtLeast(1))

fun redactHealthLogs(lines: List<String>, secrets: List<String>, maxLines: Int = 200, maxChars: Int = 240): List<String> {
    val hidden = secrets.map { it.trim() }.filter { it.length >= 4 }
    return lines
        .map { it.replace(Regex("[\\r\\n]"), " ").take(maxChars) }
        .filter { line -> !SECRET_LINE.containsMatchIn(line) && hidden.none { secret -> line.contains(secret) } }
        .takeLast(maxLines)
}

fun healthReportUrl(host: String, httpsPort: Int?): String {
    val origin = Provisioning.exchangeUrl(host, httpsPort).removeSuffix("/api/gateway/provision")
    return "$origin/api/gateway/health"
}

fun healthFingerprint(
    shizuku: String,
    capture: Boolean,
    dialer: Boolean,
    dozeAllowlisted: Boolean?,
    sipRegistered: Boolean,
    sipReason: String,
    network: String,
    batteryBucket: Int?,
    sims: String,
): String = listOf(shizuku, capture, dialer, dozeAllowlisted, sipRegistered, sipReason, network, batteryBucket, sims).joinToString("|")

val HEALTH_COMMANDS = setOf("report", "retry_shizuku", "reregister_sip")

fun acceptedHealthCommands(commands: List<String>): List<String> =
    commands.filter { it in HEALTH_COMMANDS }.distinct()
