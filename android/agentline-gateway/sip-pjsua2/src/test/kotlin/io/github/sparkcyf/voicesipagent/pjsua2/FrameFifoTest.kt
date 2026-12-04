package io.github.sparkcyf.voicesipagent.pjsua2

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class FrameFifoTest {
    private fun frame(v: Int) = ShortArray(320) { v.toShort() }

    @Test fun prefillsBeforePlaying() {
        val f = FrameFifo(targetFrames = 4, maxFrames = 10).apply { counting = true }
        repeat(3) { f.push(frame(it)) }
        assertNull(f.pop())
        f.push(frame(3))
        assertEquals(0.toShort(), f.pop()!![0])
        assertEquals(0L, f.underruns)
    }

    @Test fun burstyProducerDoesNotDropSingleFrames() {
        val f = FrameFifo(targetFrames = 4, maxFrames = 10).apply { counting = true }
        var n = 0
        // Producer delivers 3 frames, then nothing for 2 ticks; consumer ticks every 20 ms.
        repeat(200) { tick ->
            if (tick % 3 == 0) repeat(3) { f.push(frame(n++)) }
            f.pop()
        }
        assertEquals(0L, f.dropped)
        assertEquals(0L, f.resyncs)
    }

    @Test fun overflowResyncsToTheTargetOnce() {
        val f = FrameFifo(targetFrames = 4, maxFrames = 10).apply { counting = true }
        repeat(11) { f.push(frame(it)) }
        assertEquals(4, f.depth)
        assertEquals(7L, f.dropped)
        assertEquals(1L, f.resyncs)
        assertEquals(7.toShort(), f.pop()!![0])
    }

    @Test fun underrunRefillsBeforeResuming() {
        val f = FrameFifo(targetFrames = 2, maxFrames = 10).apply { counting = true }
        f.push(frame(1)); f.push(frame(2))
        assertNotNull(f.pop()); assertNotNull(f.pop())
        assertNull(f.pop())
        assertEquals(1L, f.underruns)
        f.push(frame(3))
        assertNull(f.pop())
        assertEquals(1L, f.underruns)
        f.push(frame(4))
        assertEquals(3.toShort(), f.pop()!![0])
    }

    @Test fun backlogBeforeCountingIsNotADrop() {
        val f = FrameFifo()
        repeat(30) { f.push(frame(it)) }
        assertEquals(0L, f.dropped)
        f.clear()
        assertEquals(0, f.depth)
    }
}
