package io.github.sparkcyf.voicesipagent.app

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
fun ConnectionSelfTestCard(runtime: GatewayRuntime) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var busy by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf("Checks DNS, the portal, TCP 5061, the TLS handshake, and SIP registration.") }
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("Connection self-test", style = MaterialTheme.typography.titleMedium)
            Text(message, style = MaterialTheme.typography.bodyMedium)
            Button(
                onClick = {
                    busy = true
                    message = "Checking the connection…"
                    scope.launch {
                        val settings = runtime.settings
                        val httpsPort = runtime.settingsStore.portalHttpsPort()
                        val result = withContext(Dispatchers.IO) {
                            AndroidConnectionSelfTest.run(settings, httpsPort)
                        }
                        SelfTestMemory.remember(result)
                        withContext(Dispatchers.IO) {
                            runCatching { GatewayHealthReporter(context.applicationContext).postNow(runtime) }
                        }
                        if (result.ok) runtime.restartSip()
                        message = result.message
                        busy = false
                    }
                },
                enabled = !busy,
                modifier = Modifier.fillMaxWidth(),
            ) { Text(if (busy) "Checking…" else "Connection self-test") }
        }
    }
}
