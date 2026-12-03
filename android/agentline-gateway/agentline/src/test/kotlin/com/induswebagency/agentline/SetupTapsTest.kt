package com.induswebagency.agentline

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class SetupTapsTest {
    @Test fun brandsThatNeedAnAutostartToggle() {
        assertEquals(PhoneBrand.TRANSSION, SetupTaps.brand("INFINIX", "X697"))
        assertEquals(PhoneBrand.TRANSSION, SetupTaps.brand("TECNO", "TECNO"))
        assertEquals(PhoneBrand.XIAOMI, SetupTaps.brand("Xiaomi", "Redmi"))
        assertEquals(PhoneBrand.OPPO, SetupTaps.brand("OnePlus", "OPPO"))
        assertEquals(PhoneBrand.SAMSUNG, SetupTaps.brand("samsung", "samsung"))
        assertEquals(PhoneBrand.STOCK, SetupTaps.brand("Google", "Pixel"))
    }

    @Test fun everyBrandStillHasTheOnDevicePairingTap() {
        for (brand in PhoneBrand.entries) {
            val taps = SetupTaps.manualTaps(brand)
            assertTrue(taps.any { it.id == "wireless-debugging" })
            assertTrue(taps.any { it.id == "default-dialer" })
            assertTrue(taps.any { it.id == "shizuku-boot" })
            assertEquals(5, taps.size)
        }
        assertTrue(SetupTaps.manualTaps(PhoneBrand.TRANSSION).any { it.id == "autostart-transsion" })
        assertTrue(SetupTaps.manualTaps(PhoneBrand.XIAOMI).any { it.id == "autostart-xiaomi" })
        assertTrue(SetupTaps.manualTaps(PhoneBrand.OPPO).any { it.id == "autostart-oppo" })
    }

    @Test fun delegationScriptRejectsAPackageThatCouldChangeTheCommand() {
        val script = CaptureCommands.delegationScript("com.induswebagency.agentline.gateway")
        assertTrue(script.contains("am instrument -w com.induswebagency.agentline.gateway/${CaptureCommands.INSTRUMENTATION}"))
        assertTrue(script.trimEnd().endsWith("&"))
        try {
            CaptureCommands.delegationScript("com.evil;rm")
            throw AssertionError("expected rejection")
        } catch (_: IllegalArgumentException) {
            // package names cannot carry a shell metacharacter
        }
    }
}
