package com.induswebagency.agentline

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class AudioMethodPlanTest {
    @Test fun automaticPrefersRedirectionWhenThePhoneSupportsIt() {
        assertEquals(
            listOf(AudioMethodPlan.BACKEND_REDIRECTION, AudioMethodPlan.BACKEND_DIRECT),
            AudioMethodPlan.order(AudioMethodPlan.AUTO, redirectSupported = true, directSupported = true),
        )
    }

    @Test fun automaticUsesDirectWhenRedirectionIsUnavailable() {
        assertEquals(
            listOf(AudioMethodPlan.BACKEND_DIRECT),
            AudioMethodPlan.order(AudioMethodPlan.AUTO, redirectSupported = false, directSupported = true),
        )
        assertEquals(
            emptyList<String>(),
            AudioMethodPlan.order(AudioMethodPlan.AUTO, redirectSupported = false, directSupported = false),
        )
    }

    @Test fun explicitDirectTriesRedirectionOnlyAfterDirectFails() {
        assertEquals(
            listOf(AudioMethodPlan.BACKEND_DIRECT, AudioMethodPlan.BACKEND_REDIRECTION),
            AudioMethodPlan.order(AudioMethodPlan.DIRECT, redirectSupported = true, directSupported = true),
        )
        assertEquals(
            listOf(AudioMethodPlan.BACKEND_DIRECT),
            AudioMethodPlan.order(AudioMethodPlan.DIRECT, redirectSupported = false, directSupported = true),
        )
    }

    @Test fun explicitRedirectionTriesDirectWhenRedirectionFails() {
        assertEquals(
            listOf(AudioMethodPlan.BACKEND_REDIRECTION, AudioMethodPlan.BACKEND_DIRECT),
            AudioMethodPlan.order(AudioMethodPlan.REDIRECTION, redirectSupported = true, directSupported = true),
        )
    }

    @Test fun aFalsePstnProbeDoesNotSkipBuildingRedirection() {
        assertEquals(false, AudioMethodPlan.abortRedirectionBeforeOpen(false, null))
        assertEquals(false, AudioMethodPlan.abortRedirectionBeforeOpen(null, "NoSuchMethodException: isPstnCallAudioInterceptable"))
        assertEquals("isPstnCallAudioInterceptable returned false", AudioMethodPlan.pstnProbeText(false, null))
        assertEquals(
            "isPstnCallAudioInterceptable threw: NoSuchMethodException: missing",
            AudioMethodPlan.pstnProbeText(null, "NoSuchMethodException: missing"),
        )
    }

    @Test fun aUserChosenMethodSurvivesProvisioning() {
        assertEquals(AudioMethodPlan.AUTO, AudioMethodPlan.forProvision(AudioMethodPlan.AUTO, explicit = true, chosen = true))
        assertEquals(AudioMethodPlan.REDIRECTION, AudioMethodPlan.forProvision(AudioMethodPlan.REDIRECTION, explicit = true, chosen = true))
        assertEquals(AudioMethodPlan.DIRECT, AudioMethodPlan.forProvision(AudioMethodPlan.DIRECT, explicit = false, chosen = true))
    }

    @Test fun provisioningKeepsOnlyAnExplicitChoice() {
        assertEquals(AudioMethodPlan.AUTO, AudioMethodPlan.forProvision(AudioMethodPlan.DIRECT, explicit = false))
        assertEquals(AudioMethodPlan.AUTO, AudioMethodPlan.forProvision(AudioMethodPlan.AUTO, explicit = false))
        assertEquals(AudioMethodPlan.DIRECT, AudioMethodPlan.forProvision(AudioMethodPlan.DIRECT, explicit = true))
        assertEquals(AudioMethodPlan.REDIRECTION, AudioMethodPlan.forProvision(AudioMethodPlan.REDIRECTION, explicit = true))
        assertEquals(AudioMethodPlan.AUTO, AudioMethodPlan.forProvision(9, explicit = true))
        assertTrue(runCatching { AudioMethodPlan.order(7, true, true) }.isFailure)
    }

    @Test fun forcedDirectMigratesToAutomaticEvenWhen107MarkedItExplicit() {
        val forced = AudioMethodPlan.migratedAudioMethod(AudioMethodPlan.DIRECT, userChose = false)
        assertEquals(AudioMethodPlan.AUTO, forced.first)
        assertEquals(false, forced.second)
        val chosen = AudioMethodPlan.migratedAudioMethod(AudioMethodPlan.DIRECT, userChose = true)
        assertEquals(AudioMethodPlan.DIRECT, chosen.first)
        assertEquals(true, chosen.second)
        val redirection = AudioMethodPlan.migratedAudioMethod(AudioMethodPlan.REDIRECTION, userChose = false)
        assertEquals(AudioMethodPlan.REDIRECTION, redirection.first)
        assertEquals(true, redirection.second)
    }

    @Test fun officialAndAutomaticOnApi33AttemptRedirectionFirst() {
        val facts = AudioMethodPlan.AudioRouteFacts(
            helperRedirect = true,
            inProcessAvailable = true,
            inProcessRedirect = false,
            pstnInterceptable = false,
            manageOngoingCalls = false,
            companionOverride = false,
        )
        val official = AudioMethodPlan.route(AudioMethodPlan.REDIRECTION, 33, facts)
        assertEquals(null, official.blocker)
        assertEquals(false, official.useInProcess)
        assertEquals(AudioMethodPlan.REDIRECTION, official.openMethod)
        assertEquals(AudioMethodPlan.BACKEND_REDIRECTION, official.attempts.first())
        val auto = AudioMethodPlan.route(AudioMethodPlan.AUTO, 33, facts)
        assertEquals(null, auto.blocker)
        assertEquals(false, auto.useInProcess)
        assertEquals(AudioMethodPlan.AUTO, auto.openMethod)
        assertEquals(AudioMethodPlan.BACKEND_REDIRECTION, auto.attempts.first())
    }

    @Test fun explicitRedirectionNamesMissingRequirementsAndDoesNotOpenDirect() {
        val facts = AudioMethodPlan.AudioRouteFacts(
            helperRedirect = false,
            inProcessAvailable = true,
            inProcessRedirect = false,
            pstnInterceptable = false,
            manageOngoingCalls = false,
            companionOverride = false,
        )
        val route = AudioMethodPlan.route(AudioMethodPlan.REDIRECTION, 33, facts)
        assertEquals(emptyList<String>(), route.attempts)
        val blocker = checkNotNull(route.blocker)
        assertTrue(blocker.contains("CALL_AUDIO_INTERCEPTION"))
        assertTrue(blocker.contains("pstn_interceptable=false"))
        assertTrue(blocker.contains("manage_ongoing_calls=false"))
        assertTrue(blocker.contains("companion_override=false"))
        assertTrue(blocker.contains("Re-run setup"))
        assertEquals(false, AudioMethodPlan.redirectionRequirementMissed("legacy: IllegalStateException: TYPE_TELEPHONY output unavailable"))
        assertEquals(true, AudioMethodPlan.redirectionRequirementMissed("official: IllegalStateException: PSTN audio interception unavailable"))
    }

    @Test fun twoCallsThatFallBackPersistTheMethodThatWorked() {
        val (once, firstSwitch) = AudioMethodPlan.noteWorkingFallback(
            AudioMethodPlan.FailureStreak(), AudioMethodPlan.DIRECT, AudioMethodPlan.REDIRECTION,
        )
        assertEquals(null, firstSwitch)
        assertEquals(1, once.count)
        val (_, secondSwitch) = AudioMethodPlan.noteWorkingFallback(once, AudioMethodPlan.DIRECT, AudioMethodPlan.REDIRECTION)
        assertEquals(AudioMethodPlan.REDIRECTION, secondSwitch)
    }

    @Test fun helperFailureBeforeManualRedirectionIsNotAMethodFailure() {
        assertEquals(false, AudioMethodPlan.fallbackCountsAsMethodFailure("redirection-manual",
            "helper: UnsupportedOperationException:  PSTN Call audio not accessible"))
        assertEquals(false, AudioMethodPlan.fallbackCountsAsMethodFailure("redirection-manual", ""))
        assertEquals(true, AudioMethodPlan.fallbackCountsAsMethodFailure("redirection-manual",
            "legacy: IllegalStateException: TYPE_TELEPHONY output unavailable"))
        assertEquals(true, AudioMethodPlan.fallbackCountsAsMethodFailure("direct",
            "official: IllegalStateException: PSTN audio interception unavailable"))
    }

    @Test fun blockedRedirectionProbeStillCountsAsAttemptableAudio() {
        // Samsung SM-A035F: probe false, permission held, no telephony output.
        assertEquals(true, AudioMethodPlan.audioAttemptable(AudioMethodPlan.REDIRECTION,
            direct = false, redirect = false, interceptPermission = true))
        assertEquals(true, AudioMethodPlan.audioAttemptable(AudioMethodPlan.AUTO,
            direct = false, redirect = false, interceptPermission = true))
        assertEquals(false, AudioMethodPlan.audioAttemptable(AudioMethodPlan.DIRECT,
            direct = false, redirect = false, interceptPermission = true))
        assertEquals(false, AudioMethodPlan.audioAttemptable(AudioMethodPlan.AUTO,
            direct = false, redirect = false, interceptPermission = false))
        assertTrue(AudioMethodPlan.redirectionWarning(AudioMethodPlan.REDIRECTION,
            redirect = false, interceptPermission = true, direct = false)!!.startsWith("Warning"))
        assertEquals(null, AudioMethodPlan.redirectionWarning(AudioMethodPlan.REDIRECTION,
            redirect = true, interceptPermission = true, direct = false))
    }

    @Test fun redirectedTapsEnterRedirectModeForTwoWayAudio() {
        assertEquals(true, AudioMethodPlan.needsRedirectMode(33, "redirection-manual", muteAlreadyRequested = false))
        assertEquals(true, AudioMethodPlan.needsRedirectMode(34, "redirection-helper", muteAlreadyRequested = false))
        assertEquals(false, AudioMethodPlan.needsRedirectMode(33, "redirection-manual", muteAlreadyRequested = true))
        assertEquals(false, AudioMethodPlan.needsRedirectMode(33, "direct", muteAlreadyRequested = false))
        assertEquals(false, AudioMethodPlan.needsRedirectMode(32, "redirection-manual", muteAlreadyRequested = false))
    }

    @Test fun staleHelperFailureIsNotAProblemWhenRedirectionOpened() {
        val helper = "helper: IllegalStateException: process-default audio attribution does not match helper; using explicit context"
        assertEquals("", AudioMethodPlan.openProblem("redirection-manual", helper, ""))
        assertEquals("", AudioMethodPlan.openProblem("redirection-manual",
            "helper: UnsupportedOperationException:  PSTN Call audio not accessible", ""))
    }

    @Test fun openProblemStillReportsRealFailures() {
        val helper = "helper: IllegalStateException: process-default audio attribution does not match helper"
        assertEquals("direct: IllegalStateException: x; recovered 1x",
            AudioMethodPlan.openProblem("redirection-manual", "direct: IllegalStateException: x", "recovered 1x"))
        assertEquals("recovered 1x", AudioMethodPlan.openProblem("redirection-manual", helper, "recovered 1x"))
        assertEquals(helper, AudioMethodPlan.openProblem("direct", helper, ""))
        assertEquals("", AudioMethodPlan.openProblem("direct", "", ""))
    }
}
