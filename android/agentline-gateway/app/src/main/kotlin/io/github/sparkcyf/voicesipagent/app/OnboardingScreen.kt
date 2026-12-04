package io.github.sparkcyf.voicesipagent.app

import android.Manifest
import android.app.Activity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import com.induswebagency.agentline.ProvisionLink
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
fun OnboardingScreen(
    runtime: GatewayRuntime,
    incoming: String?,
    onDone: () -> Unit,
    onClose: (() -> Unit)? = null,
) {
    val scope = rememberCoroutineScope()
    val activity = LocalContext.current as Activity
    var host by remember { mutableStateOf("agentline.induswebagency.com") }
    var port by remember { mutableStateOf("5061") }
    var username by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var transport by remember { mutableStateOf("tls") }
    var pasted by remember { mutableStateOf(incoming.orEmpty()) }
    var message by remember { mutableStateOf("Enter the server, or scan the QR from the desk.") }
    var busy by remember { mutableStateOf(false) }

    fun apply(link: ProvisionLink) {
        busy = true
        message = if (link.needsExchange) "Fetching the line from the server…" else "Saving this line…"
        scope.launch {
            val result = withContext(Dispatchers.IO) { runCatching { ProvisionClient.resolve(link) } }
            busy = false
            result.onSuccess { line ->
                runtime.applyProvision(line)
                message = "Line ${line.label.ifBlank { line.username }} saved. The phone will register on its own."
                onDone()
            }.onFailure { error ->
                message = error.message ?: "Could not use that link."
            }
        }
    }

    val scanner = rememberLauncherForActivityResult(ScanContract()) { result ->
        val text = result.contents ?: return@rememberLauncherForActivityResult
        pasted = text
        runCatching { ProvisionClient.parse(text) }.onSuccess { apply(it) }.onFailure { message = it.message ?: "That QR cannot be used." }
    }
    val camera = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (!granted) {
            message = "Camera permission is needed to scan. You can paste the link instead, or open the QR with the phone camera."
            return@rememberLauncherForActivityResult
        }
        scanner.launch(ScanOptions().setDesiredBarcodeFormats(ScanOptions.QR_CODE).setPrompt("Agent Line QR").setBeepEnabled(false))
    }

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text("Agent Line Gateway", style = MaterialTheme.typography.headlineSmall)
        Text(message, style = MaterialTheme.typography.bodyMedium)
        Button(onClick = { camera.launch(Manifest.permission.CAMERA) }, enabled = !busy, modifier = Modifier.fillMaxWidth()) {
            Text("Scan QR")
        }
        OutlinedTextField(
            value = pasted,
            onValueChange = { pasted = it },
            label = { Text("Or paste the provisioning link") },
            modifier = Modifier.fillMaxWidth(),
            minLines = 2,
        )
        Button(
            onClick = {
                runCatching { ProvisionClient.parse(pasted) }
                    .onSuccess { apply(it) }
                    .onFailure { message = it.message ?: "That link cannot be used." }
            },
            enabled = !busy && pasted.isNotBlank(),
            modifier = Modifier.fillMaxWidth(),
        ) { Text("Use link") }
        Text("Or type the account", style = MaterialTheme.typography.titleMedium)
        OutlinedTextField(host, { host = it }, label = { Text("Server") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
        OutlinedTextField(port, { port = it }, label = { Text("SIP port") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.fillMaxWidth(), singleLine = true)
        OutlinedTextField(username, { username = it }, label = { Text("Username") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
        OutlinedTextField(
            password, { password = it }, label = { Text("Password") },
            visualTransformation = PasswordVisualTransformation(), modifier = Modifier.fillMaxWidth(), singleLine = true,
        )
        OutlinedTextField(transport, { transport = it }, label = { Text("Transport (udp, tcp, or tls)") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
        if (transport.trim().equals("udp", ignoreCase = true)) {
            Text(
                "UDP uses port 5060, which is blocked on many networks. TLS on port 5061 is the path that works.",
                color = MaterialTheme.colorScheme.error,
                style = MaterialTheme.typography.bodySmall,
            )
        }
        Button(
            onClick = {
                val sipPort = port.toIntOrNull()
                if (host.isBlank() || username.isBlank() || password.isEmpty() || sipPort == null) {
                    message = "Enter the server, port, username, and password."
                    return@Button
                }
                runtime.applyProvision(
                    ProvisionedLine(host.trim(), sipPort, username.trim(), password, transport.trim().lowercase().ifBlank { "udp" }, 0, username.trim(), "", transport.equals("tls", true)),
                )
                onDone()
            },
            enabled = !busy,
            modifier = Modifier.fillMaxWidth(),
        ) { Text("Save and register") }
        Text(
            "The QR does not contain the SIP password. The phone trades the one-time token for it over HTTPS, then registers to Asterisk.",
            style = MaterialTheme.typography.bodySmall,
        )
        if (onClose != null) {
            OutlinedButton(onClick = onClose, modifier = Modifier.fillMaxWidth()) { Text("Back") }
        }
        Text(
            activity.packageName,
            style = MaterialTheme.typography.labelSmall,
        )
    }
}
