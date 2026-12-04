package io.github.sparkcyf.voicesipagent.app

import com.induswebagency.agentline.ProvisionException
import com.induswebagency.agentline.ProvisionLink
import com.induswebagency.agentline.Provisioning
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

data class ProvisionedLine(
    val host: String,
    val port: Int,
    val username: String,
    val password: String,
    val transport: String,
    val slot: Int,
    val label: String,
    val simNumber: String,
    val tlsVerify: Boolean,
    val httpsPort: Int? = null,
)

object ProvisionClient {
    /** Turns a QR, a deep link, or typed fields into a line. A token is exchanged over HTTPS. */
    fun resolve(link: ProvisionLink): ProvisionedLine {
        if (!link.needsExchange) {
            return ProvisionedLine(
                host = link.host,
                port = link.port,
                username = link.username,
                password = link.password.orEmpty(),
                transport = link.transport,
                slot = link.slot ?: 0,
                label = link.slot?.let { "Line $it" } ?: link.username,
                simNumber = "",
                tlsVerify = false,
                httpsPort = link.httpsPort,
            )
        }
        val url = URL(link.exchangeUrl())
        if (url.protocol != "https") throw ProvisionException("Provisioning requires HTTPS.")
        val conn = (url.openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 15_000
            readTimeout = 20_000
            doOutput = true
            setRequestProperty("Content-Type", "application/json")
            setRequestProperty("Accept", "application/json")
        }
        conn.outputStream.use { it.write(JSONObject().put("token", link.token).toString().toByteArray()) }
        val body = (if (conn.responseCode in 200..299) conn.inputStream else conn.errorStream)
            ?.bufferedReader()?.use { it.readText() }.orEmpty()
        if (conn.responseCode !in 200..299) {
            val json = runCatching { JSONObject(body) }.getOrNull()
            val code = json?.optString("error").orEmpty()
            val message = json?.optString("message").orEmpty()
            val fallback = message.ifBlank { "The server rejected this provisioning link (${conn.responseCode})." }
            throw ProvisionException(Provisioning.inviteError(code, fallback))
        }
        val json = JSONObject(body)
        val password = json.optString("password")
        if (password.isEmpty()) throw ProvisionException("The server did not return a SIP password.")
        return ProvisionedLine(
            host = json.optString("host").ifBlank { link.host },
            port = json.optInt("port", link.port),
            username = json.optString("username").ifBlank { link.username },
            password = password,
            transport = json.optString("transport").ifBlank { link.transport },
            slot = json.optInt("slot", link.slot ?: 0),
            label = json.optString("lineLabel").ifBlank { "Line ${json.optInt("slot", link.slot ?: 0)}" },
            simNumber = json.optString("simNumber"),
            tlsVerify = json.optBoolean("tlsVerify", false),
            httpsPort = link.httpsPort,
        )
    }

    fun parse(raw: String): ProvisionLink = Provisioning.parse(raw)
}
