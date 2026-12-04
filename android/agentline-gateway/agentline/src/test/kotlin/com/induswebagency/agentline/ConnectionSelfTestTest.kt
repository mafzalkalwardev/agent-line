package com.induswebagency.agentline

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.security.cert.CertificateExpiredException

class ConnectionSelfTestTest {
    private val target = SelfTestTarget(
        host = "agentline.induswebagency.com",
        httpsUrl = "https://agentline.induswebagency.com/",
        username = "gw01",
        password = "secret",
    )

    @Test fun stopsAtTheFirstFailedStep() {
        val seen = mutableListOf<String>()
        val checks = object : SelfTestChecks {
            override fun dns(host: String) { seen += "dns" }
            override fun https(url: String) { seen += "https" }
            override fun tcp(host: String, port: Int) { seen += "tcp" }
            override fun tls(host: String, port: Int) {
                seen += "tls"
                throw CertificateExpiredException("NotAfter")
            }
            override fun register(host: String, port: Int, username: String, password: String) { seen += "register" }
        }
        val result = runOrderedSelfTest(target, checks)
        assertEquals(listOf("dns", "https", "tcp", "tls"), seen)
        assertFalse(result.ok)
        assertEquals("tls", result.failedStep)
        assertTrue(result.message.contains("TLS handshake"))
        assertTrue(result.message.contains(DATE_TIME_HINT))
        assertFalse(result.message.contains("secret"))
    }

    @Test fun successNamesEveryStep() {
        val result = runOrderedSelfTest(target, object : SelfTestChecks {
            override fun dns(host: String) = Unit
            override fun https(url: String) = Unit
            override fun tcp(host: String, port: Int) = Unit
            override fun tls(host: String, port: Int) = Unit
            override fun register(host: String, port: Int, username: String, password: String) = Unit
        })
        assertTrue(result.ok)
        assertEquals(null, result.failedStep)
        assertTrue(result.message.contains("5061"))
    }

    @Test fun digestMatchesTheRfcVectorAndRegisterRetriesOnce() {
        val challenge = parseDigestChallenge(
            "Digest realm=\"testrealm@host.com\", qop=\"auth\", nonce=\"dcd98b7102dd2f0e8b11d0f600bfb0c093\", opaque=\"5ccc069c403ebaf9f0171e9517f40e41\"",
        )!!
        val header = digestAuthorization(challenge, "GET", "/dir/index.html", "Mufasa", "Circle Of Life", "0a4f113b")
        assertTrue(header.contains("response=\"6629fae49393a05397450978507c4ef1\""))

        val exchange = SipRegisterExchange("gw01", "secret", "agentline.induswebagency.com", "203.0.113.8", 5061)
        val first = exchange.start() as RegisterStep.Send
        assertTrue(first.message.startsWith("REGISTER sip:agentline.induswebagency.com SIP/2.0"))
        val challengeResponse = """
            SIP/2.0 401 Unauthorized
            WWW-Authenticate: Digest realm="agentline", nonce="abc", algorithm=MD5
            Content-Length: 0

        """.trimIndent().replace("\n", "\r\n") + "\r\n"
        val second = exchange.onResponse(challengeResponse) as RegisterStep.Send
        assertTrue(second.message.contains("Authorization: Digest"))
        val ok = """
            SIP/2.0 200 OK
            CSeq: 2 REGISTER
            Content-Length: 0

        """.trimIndent().replace("\n", "\r\n") + "\r\n"
        assertTrue(exchange.onResponse(ok) is RegisterStep.Ok)
        assertTrue(sipMessageComplete(ok))
        assertFalse(sipMessageComplete("SIP/2.0 200 OK\r\nContent-Length: 4\r\n\r\nno"))
    }
}
