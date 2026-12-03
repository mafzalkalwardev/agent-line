package io.github.sparkcyf.voicesipagent.app

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import com.induswebagency.agentline.SetupTaps
import io.github.sparkcyf.voicesipagent.voice.PjsuaGuard
import io.github.sparkcyf.voicesipagent.privileged.shell.InProcessCallAudio

@Composable
fun LineHealthCard(runtime: GatewayRuntime) {
    val context = LocalContext.current
    val health by runtime.health.collectAsState()
    val settings by runtime.settingsFlow.collectAsState()
    val line = runtime.lineIdentity()
    val last = runtime.lastCall()
    val capture = InProcessCallAudio.available(context)
    val sims = health.sims.joinToString(", ") { slot ->
        "SIM ${slot.slot + 1} ${slot.carrier}"
    }.ifBlank { "no SIM" }
    val lineName = when {
        line.slot in 1..10 -> "Line ${line.slot}"
        settings.username.isNotBlank() -> settings.username
        else -> "not set"
    }
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text("This phone", style = MaterialTheme.typography.titleMedium)
        Text("$lineName · ${line.label.ifBlank { settings.username.ifBlank { "waiting for setup" } }}")
        if (line.simNumber.isNotBlank()) Text(line.simNumber)
        Text("SIP ${if (health.sip.ready) "registered" else "down"} · ${PjsuaGuard.registrationText(health.sip.ready, health.sip.detail)}")
        Text("Capture ${if (capture) "ok" else "degraded"} · ${health.shizuku} ${health.shizukuDetail}")
        Text(sims)
        Text(if (settings.defaultSimSlot >= 0) "Outbound SIM ${settings.defaultSimSlot}" else "Outbound SIM follows Android")
        Text(last?.let { "Last call ${it.second}" } ?: "No call yet")
    }
}

@Composable
fun PermissionsWizard(requestDialer: () -> Unit) {
    val context = LocalContext.current
    var note by remember { mutableStateOf("After Shizuku is connected, microphone grants and the capture helper restart on their own.") }
    val brand = SetupTaps.brand(Build.MANUFACTURER ?: "", Build.BRAND ?: "")
    val permissions = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        note = "Permission dialogs finished. Pair wireless debugging if capture is still off."
    }
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("Permissions", style = MaterialTheme.typography.titleMedium)
        Text(note, style = MaterialTheme.typography.bodySmall)
        Button(onClick = { requestDialer() }, modifier = Modifier.fillMaxWidth()) { Text("1. Become the default phone app") }
        Button(
            onClick = {
                permissions.launch(runtimePermissions().toTypedArray())
            },
            modifier = Modifier.fillMaxWidth(),
        ) { Text("2. Allow microphone, phone, and notifications") }
        OutlinedButton(onClick = { openBattery(context); note = "Allow unrestricted battery use if Android asks." }, modifier = Modifier.fillMaxWidth()) {
            Text("3. Battery exemption")
        }
        OutlinedButton(onClick = { openWireless(context); note = "Turn Wireless debugging on, then pair in Shizuku with the 6-digit code." }, modifier = Modifier.fillMaxWidth()) {
            Text("4. Open wireless debugging")
        }
        OutlinedButton(onClick = { openShizuku(context) { note = it } }, modifier = Modifier.fillMaxWidth()) {
            Text("5. Open Shizuku")
        }
        OutlinedButton(
            onClick = {
                openAutostart(context, brand.name)
                note = SetupTaps.manualTaps(brand).last().detail
            },
            modifier = Modifier.fillMaxWidth(),
        ) { Text("6. Open autostart settings") }
        SetupTaps.manualTaps(brand).forEach { tap ->
            Text("${tap.title}. ${tap.detail}", style = MaterialTheme.typography.bodySmall)
        }
    }
}

private fun runtimePermissions(): List<String> = buildList {
    add(Manifest.permission.RECORD_AUDIO)
    add(Manifest.permission.READ_PHONE_STATE)
    add(Manifest.permission.CALL_PHONE)
    if (Build.VERSION.SDK_INT >= 33) add(Manifest.permission.POST_NOTIFICATIONS)
    if (Build.VERSION.SDK_INT >= 31) add(Manifest.permission.READ_PHONE_NUMBERS)
}

private fun openBattery(context: Context) {
    val pm = context.getSystemService(PowerManager::class.java) ?: return
    if (pm.isIgnoringBatteryOptimizations(context.packageName)) return
    val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, "package:${context.packageName}".toUri())
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    runCatching { context.startActivity(intent) }
}

private fun openWireless(context: Context) {
    val intents = listOf(
        Intent("android.settings.WIRELESS_DEBUGGING_SETTINGS"),
        Intent(Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS),
    )
    for (intent in intents) {
        try {
            context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            return
        } catch (_: ActivityNotFoundException) {
            continue
        }
    }
}

private fun openShizuku(context: Context, note: (String) -> Unit) {
    val launch = context.packageManager.getLaunchIntentForPackage("moe.shizuku.manager")
    if (launch == null) {
        note("Install Shizuku, then pair it with the code on the Wireless debugging screen. No computer is used.")
        runCatching {
            context.startActivity(
                Intent(Intent.ACTION_VIEW, Uri.parse("https://github.com/RikkaApps/Shizuku/releases"))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            )
        }
        return
    }
    context.startActivity(launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    note("In Shizuku, start via Wireless debugging and turn on Start on boot.")
}

private fun openAutostart(context: Context, brand: String) {
    val candidates = when (brand) {
        "XIAOMI" -> listOf("com.miui.securitycenter/com.miui.permcenter.autostart.AutoStartManagementActivity")
        "OPPO" -> listOf(
            "com.coloros.safecenter/com.coloros.safecenter.permission.startup.StartupAppListActivity",
            "com.oplus.safecenter/com.oplus.safecenter.startupapp.StartupAppListActivity",
        )
        "TRANSSION" -> listOf("com.transsion.phonemaster/com.transsion.phonemaster.autostart.AutoStartActivity")
        else -> emptyList()
    }
    for (raw in candidates) {
        val parts = raw.split("/")
        val intent = Intent().setClassName(parts[0], parts[1]).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        if (context.packageManager.resolveActivity(intent, 0) == null) continue
        if (runCatching { context.startActivity(intent) }.isSuccess) return
    }
    val details = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, "package:${context.packageName}".toUri())
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    runCatching { context.startActivity(details) }
}
