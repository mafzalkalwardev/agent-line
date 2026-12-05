package com.induswebagency.agentline

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class RedirectDiagTest {
    @Test fun splitsSectionsBeforeMethod() {
        val stats = "diag[trk st=1 dev=18#12 play=3] route[m=5 try=1 open outs=1#2,18#12 pref=18#12:ok via=pub] " +
            "devh[o1#2,o18#12] devr[o10000#12] method=redirection-manual rate=16000 downGap[a b] upGap[c]"
        val lines = RedirectDiag.lines(stats)
        assertEquals(listOf("diag", "route", "devh", "devr"), lines.map { it.first })
        assertEquals("o10000#12", lines.last().second)
    }

    @Test fun longSectionsAreChunked() {
        val body = (1..80).joinToString(",") { "o$it#$it" }
        val lines = RedirectDiag.lines("devh[$body] method=x")
        assertTrue(lines.size > 1)
        assertTrue(lines.all { it.second.length <= 170 })
        assertEquals(body, lines.joinToString("") { it.second })
    }

    @Test fun emptyAndUnrelatedStatsGiveNoLines() {
        assertTrue(RedirectDiag.lines("").isEmpty())
        assertTrue(RedirectDiag.lines("method=x downGap[a]").isEmpty())
    }
}
