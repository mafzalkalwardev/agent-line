package io.github.sparkcyf.voicesipagent.app

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.BatteryManager
import android.os.Build
import android.os.PowerManager
import com.induswebagency.agentline.AudioMethodPlan
import com.induswebagency.agentline.ProvisionException
import com.induswebagency.agentline.acceptedHealthCommands
import com.induswebagency.agentline.enqueueHealth
import com.induswebagency.agentline.healthDue
import com.induswebagency.agentline.healthFingerprint
import com.induswebagency.agentline.healthReportUrl
import com.induswebagency.agentline.redactHealthLogs
import io.github.sparkcyf.voicesipagent.privileged.HealthKeys
import io.github.sparkcyf.voicesipagent.privileged.shell.InProcessCallAudio
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/**
 * Posts a small health report to the portal about once a minute, and soon after the gateway
 * state changes. Offline reports stay in a three-deep file and are retried. The SIP password is
 * sent only as the HTTPS credential and is never written into the queue or the report.
 */
class GatewayHealthReporter(private val context: Context) {
    private val file = File(context.filesDir, "health-outbox.json")
    private var lastSentMs = 0L
    private var lastFingerprint = ""
    private var reportedFailure = false

    fun tick(runtime: GatewayRuntime) = synchronized(lock) { send(runtime, force = false) }

    /** Sends the current report immediately, including a connection self-test the user just ran. */
    fun postNow(runtime: GatewayRuntime) = synchronized(lock) { send(runtime, force = true) }

    private fun send(runtime: GatewayRuntime, force: Boolean) {
        val settings = runtime.settings
        if (!settings.sipConfigured || settings.username.isBlank()) return
        val report = buildReport(runtime, settings.password)
        val fingerprint = fingerprintOf(runtime, report)
        val pending = load()
        val now = System.currentTimeMillis()
        val changed = fingerprint != lastFingerprint
        if (!force && !healthDue(lastSentMs, now, changed || pending.isNotEmpty())) return
        val url = try {
            URL(healthReportUrl(settings.server.trim(), runtime.settingsStore.portalHttpsPort()))
        } catch (_: ProvisionException) {
            if (!reportedFailure) AppLog.w("health report skipped: server address cannot be used")
            reportedFailure = true
            lastSentMs = now
            return
        }
        if (url.protocol != "https") return
        val batch = enqueueHealth(pending, report.toString())
        val remaining = mutableListOf<String>()
        val commands = mutableListOf<String>()
        var failed = false
        for ((index, item) in batch.withIndex()) {
            val reply = post(url, settings.username, settings.password, item)
            if (reply == null) {
                failed = true
                remaining += batch.drop(index)
                break
            }
            commands += reply
        }
        save(remaining)
        lastSentMs = now
        if (failed) {
            if (!reportedFailure) AppLog.w("health report failed")
            reportedFailure = true
        } else {
            reportedFailure = false
        }
        if (remaining.isEmpty()) lastFingerprint = fingerprint
        apply(runtime, commands)
    }

    private fun apply(runtime: GatewayRuntime, commands: List<String>) {
        var again = false
        for (command in acceptedHealthCommands(commands)) {
            when (command) {
                "retry_shizuku" -> runtime.shizuku.retry()
                "reregister_sip" -> runtime.restartSip()
                "report" -> again = true
            }
        }
        if (again) lastFingerprint = ""
    }

    private fun buildReport(runtime: GatewayRuntime, password: String): JSONObject {
        val health = runtime.health.value
        val info = runCatching { context.packageManager.getPackageInfo(context.packageName, 0) }.getOrNull()
        val (level, ignoring) = battery()
        val sims = JSONArray()
        for (sim in health.sims) sims.put(JSONObject().put("slot", sim.slot).put("carrier", sim.carrier))
        val logs = JSONArray()
        for (line in redactHealthLogs(AppLog.tail.value, listOf(password))) logs.put(line)
        val privileged = health.privileged
        val doze = privileged?.get(HealthKeys.DOZE_ALLOWLISTED)
        val body = JSONObject()
            .put("appVersion", info?.versionName ?: "")
            .put("versionCode", info?.longVersionCode?.toInt() ?: 0)
            .put("android", Build.VERSION.RELEASE ?: "")
            .put("manufacturer", Build.MANUFACTURER ?: "")
            .put("model", Build.MODEL ?: "")
            .put("shizuku", health.shizuku.name)
            .put("shizukuError", health.shizukuDetail)
            .put("shizukuStep", health.shizukuStep)
            .put("capture", InProcessCallAudio.available(context))
            .put("dialer", health.holdsDialer)
            .put("dozeAllowlisted", doze ?: JSONObject.NULL)
            .put("sipRegistered", health.sip.ready)
            .put("sipReason", health.sip.detail)
            .put("network", networkKind())
            .put("batteryLevel", level ?: JSONObject.NULL)
            .put("ignoringBatteryOptimizations", ignoring ?: JSONObject.NULL)
            .put("powerSave", powerSave() ?: JSONObject.NULL)
            .put("sims", sims)
            .put("audioMethod", runtime.lastAudioMethod())
            .put("audioFailure", runtime.lastAudioFailure())
            .put("audioSetting", AudioMethodPlan.name(runtime.settings.audioMethod))
            .put("manageOngoingCalls", privileged?.get(HealthKeys.MANAGE_ONGOING_CALLS) ?: JSONObject.NULL)
            .put("companionOverride", privileged?.get(HealthKeys.COMPANION_OVERRIDE) ?: JSONObject.NULL)
            .put("pstnInterceptable", privileged?.get(HealthKeys.INTERCEPTABLE) ?: JSONObject.NULL)
            .put("interceptPermission", privileged?.get(HealthKeys.INTERCEPT_PERMISSION) ?: JSONObject.NULL)
            .put("redirectAudio", privileged?.get(HealthKeys.REDIRECT_AUDIO) ?: JSONObject.NULL)
            .put("redirectionBlocked", privileged != null && privileged[HealthKeys.REDIRECT_AUDIO] == false &&
                privileged.containsKey(HealthKeys.INTERCEPT_PERMISSION))
            .put("pstnProbe", health.privilegedDetail)
            .put("logs", logs)
        SelfTestMemory.report?.let { body.put("selfTest", it) }
        return body
    }

    private fun fingerprintOf(runtime: GatewayRuntime, report: JSONObject): String {
        val level = if (report.isNull("batteryLevel")) null else report.optInt("batteryLevel")
        return healthFingerprint(
            shizuku = report.optString("shizuku"),
            capture = report.optBoolean("capture"),
            dialer = report.optBoolean("dialer"),
            dozeAllowlisted = if (report.isNull("dozeAllowlisted")) null else report.optBoolean("dozeAllowlisted"),
            sipRegistered = report.optBoolean("sipRegistered"),
            sipReason = report.optString("sipReason"),
            network = report.optString("network"),
            batteryBucket = level?.div(10),
            sims = runtime.health.value.sims.joinToString(",") { "${it.slot}:${it.carrier}" },
        ) + "|" + report.optString("shizukuStep") + "|" + report.optString("audioMethod") + "|" + report.optString("audioFailure") +
            "|" + report.optString("audioSetting") + "|" + report.opt("manageOngoingCalls") + "|" +
            report.opt("companionOverride") + "|" + report.opt("pstnInterceptable") + "|" +
            report.opt("interceptPermission") + "|" + report.opt("redirectAudio") + "|" + report.opt("redirectionBlocked") + "|" +
            report.optString("pstnProbe") +
            "|" + report.optJSONObject("selfTest")?.optString("message").orEmpty()
    }

    companion object {
        private val lock = Any()
    }

    private fun networkKind(): String {
        val cm = context.getSystemService(ConnectivityManager::class.java) ?: return "none"
        val network = cm.activeNetwork ?: return "none"
        val caps = cm.getNetworkCapabilities(network) ?: return "none"
        return when {
            caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "mobile"
            else -> "other"
        }
    }

    private fun battery(): Pair<Int?, Boolean?> {
        val intent = runCatching {
            context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        }.getOrNull()
        val level = intent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = intent?.getIntExtra(BatteryManager.EXTRA_SCALE, -1) ?: -1
        val pct = if (level >= 0 && scale > 0) (level * 100) / scale else null
        val ignoring = runCatching {
            context.getSystemService(PowerManager::class.java)?.isIgnoringBatteryOptimizations(context.packageName)
        }.getOrNull()
        return pct to ignoring
    }

    private fun powerSave(): Boolean? = runCatching {
        context.getSystemService(PowerManager::class.java)?.isPowerSaveMode
    }.getOrNull()

    private fun post(url: URL, username: String, password: String, reportJson: String): List<String>? = try {
        val conn = (url.openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 15_000
            readTimeout = 20_000
            doOutput = true
            setRequestProperty("Content-Type", "application/json")
            setRequestProperty("Accept", "application/json")
        }
        val body = JSONObject()
            .put("username", username)
            .put("password", password)
            .put("report", JSONObject(reportJson))
        conn.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
        val code = conn.responseCode
        val text = (if (code in 200..299) conn.inputStream else conn.errorStream)
            ?.bufferedReader()?.use { it.readText() }.orEmpty()
        if (code !in 200..299) {
            null
        } else {
            val commands = runCatching { JSONObject(text).optJSONArray("commands") }.getOrNull()
            buildList {
                if (commands != null) for (i in 0 until commands.length()) add(commands.optString(i))
            }
        }
    } catch (_: Exception) {
        null
    }

    private fun load(): List<String> {
        if (!file.exists()) return emptyList()
        val array = runCatching { JSONArray(file.readText()) }.getOrNull() ?: return emptyList()
        return buildList {
            for (i in 0 until array.length()) array.optString(i).takeIf { it.isNotBlank() }?.let(::add)
        }
    }

    private fun save(items: List<String>) {
        val array = JSONArray()
        items.forEach { array.put(it) }
        file.writeText(array.toString())
    }
}
