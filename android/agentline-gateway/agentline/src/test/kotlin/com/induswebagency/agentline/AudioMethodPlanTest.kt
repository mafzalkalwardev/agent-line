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
