package com.induswebagency.agentline

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class HealthWatchdogTest {
    @Test fun captureOnDoesNothing() {
        val decision = HealthWatchdog.evaluate(sample(captureOn = true, lostSince = 0))
        assertEquals(WatchdogAction.NONE, decision.action)
    }

    @Test fun aLiveCallBlocksRestart() {
        val decision = HealthWatchdog.evaluate(sample(inCall = true, lostSince = 0))
        assertEquals(WatchdogAction.NONE, decision.action)
        assertEquals("call ringing or active; not restarting the process or SIP", decision.reason)
    }

    @Test fun aShortLossDoesNotRestart() {
        val decision = HealthWatchdog.evaluate(sample(lostSince = 90_000))
        assertEquals(WatchdogAction.NONE, decision.action)
    }

    @Test fun aSustainedLossWithTheHelperRestartsCapture() {
        val decision = HealthWatchdog.evaluate(sample(lostSince = 0))
        assertEquals(WatchdogAction.RESTART_CAPTURE, decision.action)
        assertTrue(decision.reason.contains("process restart"))
        assertTrue(decision.reason.contains("SIP re-registers before ready"))
    }

    @Test fun aSustainedLossWithoutTheHelperAsksForTheHelper() {
        val decision = HealthWatchdog.evaluate(sample(helper = false, lostSince = 0))
        assertEquals(WatchdogAction.RESTART_HELPER, decision.action)
    }

    @Test fun cooldownIsAtLeastFiveMinutesAndThenDoubles() {
        assertEquals(5 * 60_000L, HealthWatchdog.cooldownFor(1))
        assertEquals(10 * 60_000L, HealthWatchdog.cooldownFor(2))
        assertEquals(20 * 60_000L, HealthWatchdog.cooldownFor(3))
        assertEquals(60 * 60_000L, HealthWatchdog.cooldownFor(8))
        val cooled = HealthWatchdog.evaluate(sample(lostSince = 0, lastRestart = 100_000, now = 100_000 + 4 * 60_000, attempt = 1))
        assertEquals(WatchdogAction.NONE, cooled.action)
        assertTrue(cooled.reason.contains("waiting 300s"))
        val later = HealthWatchdog.evaluate(sample(lostSince = 0, lastRestart = 100_000, now = 100_000 + 5 * 60_000, attempt = 1))
        assertEquals(WatchdogAction.RESTART_CAPTURE, later.action)
        val second = HealthWatchdog.evaluate(sample(lostSince = 0, lastRestart = 100_000, now = 100_000 + 5 * 60_000, attempt = 2))
        assertEquals(WatchdogAction.NONE, second.action)
        assertTrue(second.reason.contains("waiting 600s"))
    }

    @Test fun anExistingDelegationDoesNotRestartTheProcess() {
        val decision = HealthWatchdog.evaluate(sample(lostSince = 0, alreadyDelegated = true))
        assertEquals(WatchdogAction.NONE, decision.action)
        assertTrue(decision.reason.contains("SIP stays registered"))
    }

    @Test fun lossClockClearsWhenCaptureReturns() {
        assertNull(HealthWatchdog.nextLossSince(captureOn = true, previous = 10, nowMs = 20))
        assertEquals(10L, HealthWatchdog.nextLossSince(captureOn = false, previous = 10, nowMs = 20))
        assertEquals(20L, HealthWatchdog.nextLossSince(captureOn = false, previous = null, nowMs = 20))
    }

    private fun sample(
        captureOn: Boolean = false,
        helper: Boolean = true,
        inCall: Boolean = false,
        now: Long = 100_000,
        lostSince: Long? = null,
        lastRestart: Long? = null,
        attempt: Int = 0,
        alreadyDelegated: Boolean = false,
    ) = WatchInput(
        captureOn = captureOn,
        helperConnected = helper,
        inCall = inCall,
        nowMs = now,
        captureLostSinceMs = lostSince,
        lastRestartMs = lastRestart,
        restartAttempt = attempt,
        alreadyDelegated = alreadyDelegated,
    )
}
