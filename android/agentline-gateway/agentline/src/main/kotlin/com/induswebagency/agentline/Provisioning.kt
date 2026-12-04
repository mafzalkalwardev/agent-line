package com.induswebagency.agentline

/**
 * One-screen provisioning for Agent Line Gateway.
 *
 * A QR code or `agentline://provision` link carries the server, the SIP username, the transport,
 * and a one-time token. The SIP password is never in the link: the phone exchanges the token
 * over HTTPS. A password query on the same link is ignored so a tampered QR cannot substitute one.
 */
data class ProvisionLink(
    val host: String,
    val port: Int,
    val username: String,
    val transport: String,
    val token: String?,
    val password: String?,
    val httpsPort: Int?,
    val slot: Int?,
) {
    /** True when the SIP password must be fetched from the portal. */
    val needsExchange: Boolean get() = !token.isNullOrBlank()

    fun exchangeUrl(): String = Provisioning.exchangeUrl(host, httpsPort)
}

class ProvisionException(message: String) : IllegalArgumentException(message)

object Provisioning {
    private val HOST = Regex("^[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$")
    private val USER = Regex("^[A-Za-z0-9._-]{1,32}$")
    private val TOKEN = Regex("^[A-Za-z0-9_-]{16,128}$")
    private val GW = Regex("^gw(\\d{2})$")
    private val TRANSPORTS = setOf("udp", "tcp", "tls")

    fun parse(raw: String): ProvisionLink {
        val text = raw.trim()
        if (text.isEmpty()) throw ProvisionException("Paste the server address or the provisioning link.")
        if (text.startsWith("{")) throw ProvisionException("Paste the provisioning link, not a JSON blob.")
        val query = when {
            text.startsWith("agentline://") -> queryOf(text)
            text.startsWith("https://") || text.startsWith("http://") -> {
                if (text.startsWith("http://")) throw ProvisionException("Provisioning links must use HTTPS.")
                queryOf(text)
            }
            text.contains("://") -> throw ProvisionException("That link is not an Agent Line provisioning link.")
            else -> throw ProvisionException("Enter the server, username, and password, or scan the QR.")
        }
        if (query.keys.any { it.equals("password", ignoreCase = true) } && query["token"].isNullOrBlank()) {
            // A password-only link is accepted for a typed fallback the server does not generate.
        }
        val host = query.require("host")
        if (!HOST.matches(host) || host == "." || host.contains("..")) {
            throw ProvisionException("That server address cannot be used.")
        }
        val port = query.port("port", 5060)
        val username = query.require("username")
        if (!USER.matches(username)) throw ProvisionException("That SIP username cannot be used.")
        val transport = (query["transport"] ?: "udp").lowercase()
        if (transport !in TRANSPORTS) throw ProvisionException("Transport must be udp, tcp, or tls.")
        val token = query["token"]?.trim()?.ifEmpty { null }
        if (token != null && !TOKEN.matches(token)) throw ProvisionException("That provisioning token cannot be used.")
        val password = if (token != null) null else query["password"]?.takeIf { it.isNotEmpty() }
        if (token == null && password.isNullOrEmpty()) {
            throw ProvisionException("This link has no provisioning token. Ask for a new QR.")
        }
        val httpsPort = query["httpsPort"]?.let { https ->
            https.toIntOrNull()?.takeIf { it in 1..65535 } ?: throw ProvisionException("That HTTPS port cannot be used.")
        }
        val slot = query["slot"]?.toIntOrNull()?.takeIf { it in 1..10 } ?: slotOf(username)
        return ProvisionLink(host, port, username, transport, token, password, httpsPort, slot)
    }

    fun exchangeUrl(host: String, httpsPort: Int?): String {
        if (!HOST.matches(host)) throw ProvisionException("That server address cannot be used.")
        val port = if (httpsPort == null || httpsPort == 443) "" else ":$httpsPort"
        return "https://$host$port/api/gateway/provision"
    }

    fun slotOf(username: String): Int? =
        GW.matchEntire(username)?.groupValues?.get(1)?.toIntOrNull()?.takeIf { it in 1..10 }

    /** Distinct sentences for a rejected invite. A known code wins over the server's wording. */
    fun inviteError(code: String, serverMessage: String): String {
        val local = when (code.trim().lowercase()) {
            "expired" -> "This invite has expired. Ask the admin for a new one."
            "used", "already_used" -> "This invite was already used. Ask the admin for a new one."
            "revoked" -> "This invite was revoked. Ask the admin for a new one."
            "invalid" -> "This invite is not valid. Ask the admin for a new one."
            else -> ""
        }
        return local.ifBlank { serverMessage.ifBlank { "This invite is not valid. Ask the admin for a new one." } }
    }

    private fun queryOf(uri: String): Map<String, String> {
        val q = uri.substringAfter("?", missingDelimiterValue = "")
        if (q.isEmpty()) throw ProvisionException("That provisioning link is missing its details.")
        if (q.contains(" ") || q.contains("#")) throw ProvisionException("That provisioning link cannot be used.")
        return q.split("&").mapNotNull { part ->
            if (part.isEmpty()) return@mapNotNull null
            val key = part.substringBefore("=")
            val value = decode(part.substringAfter("=", ""))
            if (key.isEmpty()) return@mapNotNull null
            key to value
        }.toMap()
    }

    private fun decode(value: String): String = try {
        // String charset, not Charset. decode(String, Charset) is API 33 and missing on Android 11.
        java.net.URLDecoder.decode(value, "UTF-8")
    } catch (_: IllegalArgumentException) {
        throw ProvisionException("That provisioning link cannot be read.")
    }

    private fun Map<String, String>.require(key: String): String =
        this[key]?.trim()?.takeIf { it.isNotEmpty() } ?: throw ProvisionException("The link is missing $key.")

    private fun Map<String, String>.port(key: String, default: Int): Int {
        val raw = this[key] ?: return default
        return raw.toIntOrNull()?.takeIf { it in 1..65535 } ?: throw ProvisionException("That SIP port cannot be used.")
    }
}
