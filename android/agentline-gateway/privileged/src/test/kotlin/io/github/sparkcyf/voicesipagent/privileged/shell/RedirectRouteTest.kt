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
}
