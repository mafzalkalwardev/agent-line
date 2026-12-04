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
}
