package io.github.sparkcyf.voicesipagent.app

import com.induswebagency.agentline.ProvisionException
import com.induswebagency.agentline.RegisterStep
import com.induswebagency.agentline.SelfTestChecks
import com.induswebagency.agentline.SelfTestResult
import com.induswebagency.agentline.SelfTestStep
import com.induswebagency.agentline.SelfTestStopped
import com.induswebagency.agentline.SelfTestTarget
import com.induswebagency.agentline.SipRegisterExchange
import com.induswebagency.agentline.certificateProblem
import com.induswebagency.agentline.healthReportUrl
import com.induswebagency.agentline.runOrderedSelfTest
import com.induswebagency.agentline.sipMessageComplete
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Socket
import java.net.URL
import java.time.Instant
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SSLParameters
import javax.net.ssl.SSLSocket
import javax.net.ssl.SSLSocketFactory

object SelfTestMemory {
    @Volatile var report: JSONObject? = null

    fun remember(result: SelfTestResult) {
        report = JSONObject()
            .put("ok", result.ok)
            .put("failedStep", result.failedStep ?: JSONObject.NULL)
            .put("message", result.message)
            .put("at", Instant.now().toString())
    }
}

object AndroidConnectionSelfTest {
    fun run(settings: GatewaySettings, httpsPort: Int?): SelfTestResult {
        val host = settings.server.trim()
        val httpsUrl = try {
            healthReportUrl(host, httpsPort).removeSuffix("/api/gateway/health") + "/"
        } catch (_: ProvisionException) {
            ""
        }
        val target = SelfTestTarget(
            host = host,
            httpsUrl = httpsUrl,
            sipPort = 5061,
            username = settings.username,
            password = settings.password,
        )
        return runOrderedSelfTest(target, SocketChecks())
    }
}

private class SocketChecks : SelfTestChecks {
    override fun dns(host: String) {
        val addresses = try {
            InetAddress.getAllByName(host)
        } catch (error: Exception) {
            throw SelfTestStopped(SelfTestStep.DNS, error.message ?: "lookup failed")
        }
        if (addresses.isEmpty()) throw SelfTestStopped(SelfTestStep.DNS, "no addresses")
    }

    override fun https(url: String) {
        if (!url.startsWith("https://")) throw SelfTestStopped(SelfTestStep.HTTPS, "The portal address is not HTTPS.")
        val conn = (URL(url).openConnection() as HttpsURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 10_000
            readTimeout = 10_000
            instanceFollowRedirects = true
        }
        try {
            conn.responseCode
        } catch (error: Exception) {
            throw SelfTestStopped(SelfTestStep.HTTPS, error.message ?: "portal unreachable", certificateProblem(error))
        } finally {
            conn.disconnect()
        }
    }

    override fun tcp(host: String, port: Int) {
        try {
            Socket().use { socket ->
                socket.connect(InetSocketAddress(host, port), 8_000)
            }
        } catch (error: Exception) {
            throw SelfTestStopped(SelfTestStep.TCP, error.message ?: "connection failed")
        }
    }

    override fun tls(host: String, port: Int) {
        try {
            openTls(host, port).close()
        } catch (error: Exception) {
            throw SelfTestStopped(SelfTestStep.TLS, error.message ?: "handshake failed", certificateProblem(error))
        }
    }

    override fun register(host: String, port: Int, username: String, password: String) {
        if (username.isBlank() || password.isEmpty()) {
            throw SelfTestStopped(SelfTestStep.REGISTER, "the phone has no SIP username or password yet")
        }
        try {
            openTls(host, port).use { socket ->
                val local = socket.localAddress?.hostAddress ?: "127.0.0.1"
                val exchange = SipRegisterExchange(username, password, host, local, socket.localPort)
                var step: RegisterStep = exchange.start()
                var sent = 0
                while (true) {
                    val current = step
                    if (current !is RegisterStep.Send) break
                    if (sent >= 2) throw SelfTestStopped(SelfTestStep.REGISTER, "the PBX kept asking for a sign-in")
                    socket.getOutputStream().write(current.message.toByteArray(Charsets.UTF_8))
                    socket.getOutputStream().flush()
                    sent += 1
                    step = exchange.onResponse(readSip(socket))
                }
                when (val outcome = step) {
                    is RegisterStep.Ok -> Unit
                    is RegisterStep.Failed -> throw SelfTestStopped(SelfTestStep.REGISTER, outcome.detail)
                    is RegisterStep.Send -> throw SelfTestStopped(SelfTestStep.REGISTER, "the PBX did not answer the REGISTER")
                }
            }
        } catch (stopped: SelfTestStopped) {
            throw stopped
        } catch (error: Exception) {
            throw SelfTestStopped(SelfTestStep.REGISTER, error.message ?: "SIP registration failed", certificateProblem(error))
        }
    }
}

private fun openTls(host: String, port: Int): SSLSocket {
    val socket = (SSLSocketFactory.getDefault().createSocket() as SSLSocket)
    socket.connect(InetSocketAddress(host, port), 8_000)
    socket.soTimeout = 8_000
    val params = SSLParameters()
    params.endpointIdentificationAlgorithm = "HTTPS"
    socket.sslParameters = params
    socket.startHandshake()
    return socket
}

private fun readSip(socket: Socket): String {
    val input = socket.getInputStream()
    val body = ByteArrayOutputStream()
    val buf = ByteArray(2048)
    while (body.size() < 65_536) {
        val n = input.read(buf)
        if (n < 0) break
        body.write(buf, 0, n)
        // Charset overload of ByteArrayOutputStream.toString is API 33. The name overload works on Android 11.
        val text = body.toString("UTF-8")
        if (sipMessageComplete(text)) return text
    }
    return body.toString("UTF-8")
}
