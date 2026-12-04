package io.github.sparkcyf.voicesipagent.privileged.shell

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class RedirectRouteTest {
    @Test fun gateOpensOnlyForTelephonyUplink() {
        assertTrue(RedirectRoute.gateOpen(18))
        assertFalse(RedirectRoute.gateOpen(2)) // built-in speaker: Line 2/6 on 1.0.12
        assertFalse(RedirectRoute.gateOpen(1)) // earpiece
        assertFalse(RedirectRoute.gateOpen(-1)) // unknown or no route
    }

    @Test fun outputsAreListedCompactly() {
        assertEquals("none", RedirectRoute.describeOutputs(emptyList()))
        assertEquals("1#2,2#3,18#25", RedirectRoute.describeOutputs(listOf(1 to 2, 2 to 3, 18 to 25)))
        val many = (1..15).map { it to it }
        assertTrue(RedirectRoute.describeOutputs(many).endsWith(",+3"))
    }

    @Test fun allDevicesShowDirectionAndHiddenInternalTypeOfUnknowns() {
        val text = RedirectRoute.describeDevices(listOf(
            RedirectRoute.Dev(1, 2, true, 0x2), RedirectRoute.Dev(15, 3, false, 0x80000004.toInt()),
            RedirectRoute.Dev(0, 9, true, 0x10000)))
        assertEquals("o1#2,i15#3,o0#9/x10000", text)
        assertEquals("none", RedirectRoute.describeDevices(emptyList()))
    }

    @Test fun rawPortsAreListedInHex() {
        assertEquals("o10000#12,i80000004#3", RedirectRoute.describeRaw(
            listOf(Triple(0x10000, 12, true), Triple(0x80000004.toInt(), 3, false))))
        assertEquals("none", RedirectRoute.describeRaw(emptyList()))
    }
}
