package io.github.sparkcyf.voicesipagent.app

import android.annotation.SuppressLint
import android.content.Context
import android.media.AudioManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.BatteryManager
import android.os.PowerManager
import android.provider.Settings
import android.telephony.TelephonyManager

/**
 * What the gateway app itself sees during a redirected call, to tell vendor causes apart when the
 * call-audio route is missing: its own AudioManager device list, battery saver, battery level,
 * and Wi-Fi calling. Wi-Fi calling puts the call on IMS over Wi-Fi, which has no modem audio to
 * redirect. Never throws and never logs numbers.
 */
internal object CallEnvironment {
    fun lines(context: Context): List<String> = listOf("app devs: ${devices(context)}", "env: ${environment(context)}")

    private fun devices(context: Context): String = runCatching {
        val am = context.getSystemService(AudioManager::class.java)
        am.getDevices(AudioManager.GET_DEVICES_ALL).joinToString(",") { "${if (it.isSink) "o" else "i"}${it.type}#${it.id}" }
            .ifEmpty { "none" }.take(200)
    }.getOrElse { "err ${it.javaClass.simpleName}" }

    @SuppressLint("MissingPermission")
    private fun environment(context: Context): String {
        val power = runCatching { context.getSystemService(PowerManager::class.java).isPowerSaveMode }.getOrNull()
        val battery = runCatching {
            context.getSystemService(BatteryManager::class.java).getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
        }.getOrNull()
        val wifiCalling = listOf("wfc_ims_enabled", "wifi_call_enable", "wifi_call_enabled", "wfc_ims_mode")
            .mapNotNull { key -> setting(context, key) }.ifEmpty { listOf("unknown") }.joinToString(",")
        val data = runCatching { context.getSystemService(TelephonyManager::class.java).dataNetworkType }.getOrNull()
        return "powersave=$power battery=$battery% net=${network(context)} wfc=[$wifiCalling] dataNetType=$data".take(220)
    }

    private fun network(context: Context): String = runCatching {
        val cm = context.getSystemService(ConnectivityManager::class.java)
        val kinds = cm.allNetworks.mapNotNull { cm.getNetworkCapabilities(it) }.flatMap { caps ->
            buildList {
                if (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) add("wifi")
                if (caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) add("mobile")
            }
        }.distinct()
        val active = cm.getNetworkCapabilities(cm.activeNetwork)?.let {
            if (it.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) "wifi" else if (it.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) "mobile" else "other"
        } ?: "none"
        "$active(all=${kinds.joinToString("+").ifEmpty { "none" }})"
    }.getOrElse { "unknown" }

    private fun setting(context: Context, key: String): String? {
        val resolver = context.contentResolver
        for ((scope, read) in listOf<Pair<String, () -> String?>>(
            "g" to { Settings.Global.getString(resolver, key) },
            "s" to { Settings.System.getString(resolver, key) },
            "x" to { Settings.Secure.getString(resolver, key) },
        )) {
            val value = runCatching { read() }.getOrNull()
            if (value != null) return "$scope:$key=$value"
        }
        return null
    }
}
