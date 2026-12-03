package com.induswebagency.agentline

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class HealthReportTest {
    @Test fun sendsOnChangeAndThenOnceAMinute() {
        assertTrue(healthDue(lastSentMs = 0, nowMs = 5_000, changed = true))
        assertFalse(healthDue(lastSentMs = 10_000, nowMs = 12_000, changed = true))
        assertFalse(healthDue(lastSentMs = 10_000, nowMs = 20_000, changed = false))
        assertTrue(healthDue(lastSentMs = 10_000, nowMs = 70_000, changed = false))
    }

    @Test fun queueStaysSmallAndLogsDropSecrets() {
        assertEquals(listOf("b", "c"), enqueueHealth(listOf("a", "b"), "c", max = 2))
        val logs = redactHealthLogs(
            listOf("sip up", "password=super-secret-value", "token abcdefghijklmnop", "tail"),
            secrets = listOf("super-secret-value", "abcdefghijklmnop"),
        )
        assertEquals(listOf("sip up", "tail"), logs)
        assertEquals(listOf("retry_shizuku"), acceptedHealthCommands(listOf("reboot", "retry_shizuku", "retry_shizuku")))
        assertEquals("https://89.168.127.135/api/gateway/health", healthReportUrl("89.168.127.135", null))
        assertEquals("https://pbx.example:8443/api/gateway/health", healthReportUrl("pbx.example", 8443))
    }
}
