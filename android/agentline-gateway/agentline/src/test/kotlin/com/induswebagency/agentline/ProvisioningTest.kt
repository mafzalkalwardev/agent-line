package com.induswebagency.agentline

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ProvisioningTest {
    @Test fun parsesATokenLinkWithoutKeepingAPassword() {
        val link = Provisioning.parse(
            "agentline://provision?host=agentline.example&port=5060&username=gw03&transport=tcp&token=abcdefghijklmnopqrstuvwxyz12&password=should-not-stick&slot=3",
        )
        assertEquals("agentline.example", link.host)
        assertEquals(5060, link.port)
        assertEquals("gw03", link.username)
        assertEquals("tcp", link.transport)
        assertEquals("abcdefghijklmnopqrstuvwxyz12", link.token)
        assertNull(link.password)
        assertEquals(3, link.slot)
        assertTrue(link.needsExchange)
        assertEquals("https://agentline.example/api/gateway/provision", link.exchangeUrl())
        assertFalse(link.exchangeUrl().startsWith("http://"))
    }

    @Test fun parsesAPercentEncodedHostAndAUrlSafeToken() {
        val link = Provisioning.parse(
            "agentline://provision?host=pbx%2Eexample&port=5060&username=gw03&transport=udp&token=abc-def_ghijklmnop",
        )
        assertEquals("pbx.example", link.host)
        assertEquals(5060, link.port)
        assertEquals("gw03", link.username)
        assertEquals("abc-def_ghijklmnop", link.token)
        assertEquals(3, link.slot)
        assertTrue(link.needsExchange)
        assertNull(link.password)
        // decode(String, Charset) is API 33. Android 11 only has decode(String, String).
        val bytecode = javaClass.classLoader.getResourceAsStream("com/induswebagency/agentline/Provisioning.class")!!
            .use { it.readBytes() }
        val constantPool = String(bytecode, Charsets.ISO_8859_1)
        assertFalse(constantPool.contains("(Ljava/lang/String;Ljava/nio/charset/Charset;)Ljava/lang/String;"))
        assertTrue(constantPool.contains("(Ljava/lang/String;Ljava/lang/String;)Ljava/lang/String;"))
    }

    @Test fun keepsAnExplicitHttpsPortAndDecodesTheHost() {
        val link = Provisioning.parse(
            "agentline://provision?host=pbx.example&port=5061&username=gw10&transport=TLS&token=tok_0123456789abcdef&httpsPort=8443",
        )
        assertEquals("tls", link.transport)
        assertEquals(8443, link.httpsPort)
        assertEquals(10, link.slot)
        assertEquals("https://pbx.example:8443/api/gateway/provision", link.exchangeUrl())
    }

    @Test fun rejectsCleartextAndAMissingToken() {
        assertFails { Provisioning.parse("http://agentline.example/provision?host=agentline.example&username=gw01&token=abcdefghijklmnopqrstuvwxyz12") }
        assertFails { Provisioning.parse("agentline://provision?host=agentline.example&username=gw01&port=5060") }
        assertFails { Provisioning.parse("agentline://provision?host=bad host&username=gw01&token=abcdefghijklmnopqrstuvwxyz12") }
        assertFails { Provisioning.parse("agentline://provision?host=agentline.example&username=gw01&token=short&port=5060") }
        assertFails { Provisioning.parse("agentline://provision?host=agentline.example&username=gw99&transport=sctp&token=abcdefghijklmnopqrstuvwxyz12") }
    }

    @Test fun passwordOnlyLinkIsTheTypedFallback() {
        val link = Provisioning.parse(
            "agentline://provision?host=10.1.2.3&port=5060&username=infinix&password=phone-secret&transport=udp",
        )
        assertEquals("phone-secret", link.password)
        assertFalse(link.needsExchange)
        assertNull(link.slot)
    }

    @Test fun inviteErrorsStayDistinct() {
        assertEquals("This invite has expired. Ask the admin for a new one.", Provisioning.inviteError("expired", "nope"))
        assertEquals("This invite was already used. Ask the admin for a new one.", Provisioning.inviteError("used", ""))
        assertEquals("This invite was revoked. Ask the admin for a new one.", Provisioning.inviteError("revoked", "revoked"))
        assertEquals("This invite is not valid. Ask the admin for a new one.", Provisioning.inviteError("invalid", ""))
        assertEquals("Wait a minute.", Provisioning.inviteError("limited", "Wait a minute."))
    }

    private fun assertFails(block: () -> Unit) {
        try {
            block()
        } catch (_: ProvisionException) {
            return
        }
        throw AssertionError("expected ProvisionException")
    }
}
