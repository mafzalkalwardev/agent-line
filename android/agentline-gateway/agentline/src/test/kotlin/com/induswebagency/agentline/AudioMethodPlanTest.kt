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

    @Test fun upgradeKeepsASavedDirectOrRedirectionChoice() {
        assertEquals(true, AudioMethodPlan.explicitFromStored(AudioMethodPlan.DIRECT, markerPresent = false, markerValue = false))
        assertEquals(true, AudioMethodPlan.explicitFromStored(AudioMethodPlan.REDIRECTION, markerPresent = false, markerValue = false))
        assertEquals(false, AudioMethodPlan.explicitFromStored(AudioMethodPlan.AUTO, markerPresent = false, markerValue = false))
        assertEquals(false, AudioMethodPlan.explicitFromStored(AudioMethodPlan.DIRECT, markerPresent = true, markerValue = false))
        assertEquals(true, AudioMethodPlan.explicitFromStored(AudioMethodPlan.AUTO, markerPresent = true, markerValue = true))
    }
}
