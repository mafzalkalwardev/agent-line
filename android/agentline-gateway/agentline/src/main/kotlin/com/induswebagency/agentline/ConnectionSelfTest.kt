package com.induswebagency.agentline

import java.security.MessageDigest

enum class SelfTestStep { DNS, HTTPS, TCP, TLS, REGISTER }

class SelfTestStopped(
    val step: SelfTestStep,
    message: String,
    val certificate: Boolean = false,
) : Exception(message)

data class SelfTestTarget(
    val host: String,
    val httpsUrl: String,
    val sipPort: Int = 5061,
    val username: String,
    val password: String,
)

data class SelfTestResult(
    val ok: Boolean,
    val failedStep: String?,
    val message: String,
)

interface SelfTestChecks {
    fun dns(host: String)
    fun https(url: String)
    fun tcp(host: String, port: Int)
    fun tls(host: String, port: Int)
    fun register(host: String, port: Int, username: String, password: String)
}

const val DATE_TIME_HINT = "Check automatic date & time is turned on."

fun certificateProblem(error: Throwable): Boolean {
    var current: Throwable? = error
    while (current != null) {
        val name = current.javaClass.name
        val message = current.message?.lowercase().orEmpty()
        if (name.contains("Certificate") || name.contains("CertPath")) return true
        if ("certificate" in message || "certpath" in message || "pkix" in message) return true
        if ("not yet valid" in message || "validity" in message || message.contains("expired")) return true
        current = current.cause
    }
    return false
}

fun describeSelfTestFailure(step: SelfTestStep, detail: String, certificate: Boolean, host: String, port: Int): String {
    val clock = if (certificate) " $DATE_TIME_HINT" else ""
    val extra = detail.trim()
    return when (step) {
        SelfTestStep.DNS -> "The phone could not look up $host. Check the internet connection and the server name."
        SelfTestStep.HTTPS -> "The phone could not reach the portal over HTTPS.$clock${if (extra.isEmpty()) "" else " $extra"}"
        SelfTestStep.TCP -> "The phone could not open TCP port $port on $host. That port is often blocked."
        SelfTestStep.TLS -> "The TLS handshake with $host:$port failed.$clock${if (extra.isEmpty()) "" else " $extra"}"
        SelfTestStep.REGISTER -> if (extra.isEmpty()) "SIP registration failed.$clock" else "SIP registration failed: $extra.$clock"
    }.trim()
}

fun runOrderedSelfTest(target: SelfTestTarget, checks: SelfTestChecks): SelfTestResult {
    if (target.host.isBlank()) {
        return failed(SelfTestStep.DNS, "The phone has no server address yet.", false, target)
    }
    val steps = listOf(
        SelfTestStep.DNS to { checks.dns(target.host) },
        SelfTestStep.HTTPS to { checks.https(target.httpsUrl) },
        SelfTestStep.TCP to { checks.tcp(target.host, target.sipPort) },
        SelfTestStep.TLS to { checks.tls(target.host, target.sipPort) },
        SelfTestStep.REGISTER to { checks.register(target.host, target.sipPort, target.username, target.password) },
    )
    for ((step, action) in steps) {
        try {
            action()
        } catch (stopped: SelfTestStopped) {
            return failed(stopped.step, stopped.message ?: "", stopped.certificate, target)
        } catch (error: Exception) {
            return failed(step, error.message ?: "", certificateProblem(error), target)
        }
    }
    return SelfTestResult(
        ok = true,
        failedStep = null,
        message = "DNS, the portal, TCP ${target.sipPort}, TLS, and SIP registration all succeeded.",
    )
}

private fun failed(step: SelfTestStep, detail: String, certificate: Boolean, target: SelfTestTarget): SelfTestResult =
    SelfTestResult(
        ok = false,
        failedStep = step.name.lowercase(),
        message = describeSelfTestFailure(step, detail, certificate, target.host.ifBlank { "the server" }, target.sipPort),
    )

/** One REGISTER exchange, including a single digest retry. No sockets. */
class SipRegisterExchange(
    private val username: String,
    private val password: String,
    private val domain: String,
    private val localIp: String,
    private val localPort: Int,
    private val cnonce: String = "0a4f113b",
) {
    private var cseq = 1
    private val callId = "selftest-$username"
    private val fromTag = "selftest"
    private var challenged = false

    fun start(): RegisterStep = RegisterStep.Send(render(null))

    fun onResponse(raw: String): RegisterStep {
        val response = parseSipResponse(raw) ?: return RegisterStep.Failed("The PBX did not answer with SIP.")
        if (response.code in 200..299) return RegisterStep.Ok("registered")
        if ((response.code == 401 || response.code == 407) && !challenged) {
            val header = response.header(if (response.code == 407) "Proxy-Authenticate" else "WWW-Authenticate")
                ?: return RegisterStep.Failed("The PBX did not say how to sign in.")
            val challenge = parseDigestChallenge(header) ?: return RegisterStep.Failed("The PBX sign-in challenge could not be read.")
            val authorization = try {
                digestAuthorization(challenge, "REGISTER", "sip:$domain", username, password, cnonce)
            } catch (error: IllegalArgumentException) {
                return RegisterStep.Failed(error.message ?: "The PBX sign-in challenge is not supported.")
            }
            challenged = true
            cseq += 1
            val name = if (response.code == 407) "Proxy-Authorization" else "Authorization"
            return RegisterStep.Send(render("$name: $authorization"))
        }
        if (response.code == 401 || response.code == 407) return RegisterStep.Failed("the line password was rejected")
        return RegisterStep.Failed("${response.code} ${response.reason}".trim())
    }

    private fun render(authorization: String?): String {
        val branch = "z9hG4bKself$cseq"
        return buildString {
            append("REGISTER sip:$domain SIP/2.0\r\n")
            append("Via: SIP/2.0/TLS $localIp:$localPort;branch=$branch;rport\r\n")
            append("Max-Forwards: 70\r\n")
            append("From: <sip:$username@$domain>;tag=$fromTag\r\n")
            append("To: <sip:$username@$domain>\r\n")
            append("Call-ID: $callId\r\n")
            append("CSeq: $cseq REGISTER\r\n")
            append("Contact: <sip:$username@$localIp:$localPort;transport=tls>\r\n")
            append("Expires: 60\r\n")
            if (authorization != null) append(authorization).append("\r\n")
            append("Content-Length: 0\r\n\r\n")
        }
    }
}

sealed class RegisterStep {
    data class Send(val message: String) : RegisterStep()
    data class Ok(val detail: String) : RegisterStep()
    data class Failed(val detail: String) : RegisterStep()
}

data class SipStatusLine(val code: Int, val reason: String, val headers: List<Pair<String, String>>) {
    fun header(name: String): String? = headers.firstOrNull { it.first.equals(name, ignoreCase = true) }?.second
}

fun parseSipResponse(raw: String): SipStatusLine? {
    val text = raw.replace("\r\n", "\n")
    val head = text.substringBefore("\n\n")
    val lines = unfold(head.split('\n').filter { it.isNotEmpty() })
    val start = lines.firstOrNull()?.trim() ?: return null
    if (!start.startsWith("SIP/2.0")) return null
    val parts = start.split(' ', limit = 3)
    val code = parts.getOrNull(1)?.toIntOrNull() ?: return null
    val headers = lines.drop(1).mapNotNull { line ->
        val idx = line.indexOf(':')
        if (idx <= 0) null else line.substring(0, idx).trim() to line.substring(idx + 1).trim()
    }
    return SipStatusLine(code, parts.getOrElse(2) { "" }, headers)
}

fun sipMessageComplete(buffer: String): Boolean {
    val marker = if ("\r\n\r\n" in buffer) "\r\n\r\n" else if ("\n\n" in buffer) "\n\n" else return false
    val head = buffer.substringBefore(marker)
    val length = Regex("(?im)^content-length:\\s*(\\d+)").find(head)?.groupValues?.get(1)?.toIntOrNull() ?: return true
    val body = buffer.substringAfter(marker)
    return body.toByteArray(Charsets.UTF_8).size >= length
}

private fun unfold(lines: List<String>): List<String> {
    val out = ArrayList<String>()
    for (line in lines) {
        if ((line.startsWith(" ") || line.startsWith("\t")) && out.isNotEmpty()) {
            out[out.lastIndex] = out.last() + " " + line.trim()
        } else out += line
    }
    return out
}

data class DigestChallenge(val params: Map<String, String>)

fun parseDigestChallenge(header: String): DigestChallenge? {
    val text = header.trim()
    if (!text.startsWith("Digest", ignoreCase = true)) return null
    val params = HashMap<String, String>()
    for (part in text.substring(6).split(',')) {
        val eq = part.indexOf('=')
        if (eq < 0) continue
        params[part.substring(0, eq).trim().lowercase()] = part.substring(eq + 1).trim().trim('"')
    }
    if (params["realm"].isNullOrEmpty() || params["nonce"].isNullOrEmpty()) return null
    return DigestChallenge(params)
}

fun digestAuthorization(
    challenge: DigestChallenge,
    method: String,
    uri: String,
    username: String,
    password: String,
    cnonce: String,
    nc: Int = 1,
): String {
    val algorithm = challenge.params["algorithm"] ?: "MD5"
    if (!algorithm.equals("MD5", ignoreCase = true)) throw IllegalArgumentException("unsupported digest algorithm $algorithm")
    val realm = challenge.params.getValue("realm")
    val nonce = challenge.params.getValue("nonce")
    val qop = challenge.params["qop"]?.split(',')?.any { it.trim().equals("auth", ignoreCase = true) } == true
    val ha1 = md5("$username:$realm:$password")
    val ha2 = md5("$method:$uri")
    val sb = StringBuilder("Digest username=\"$username\", realm=\"$realm\", nonce=\"$nonce\", uri=\"$uri\"")
    if (qop) {
        val ncHex = "%08x".format(nc)
        val response = md5("$ha1:$nonce:$ncHex:$cnonce:auth:$ha2")
        sb.append(", response=\"$response\", qop=auth, nc=$ncHex, cnonce=\"$cnonce\"")
    } else {
        sb.append(", response=\"${md5("$ha1:$nonce:$ha2")}\"")
    }
    sb.append(", algorithm=MD5")
    challenge.params["opaque"]?.let { sb.append(", opaque=\"$it\"") }
    return sb.toString()
}

private fun md5(value: String): String =
    MessageDigest.getInstance("MD5").digest(value.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
