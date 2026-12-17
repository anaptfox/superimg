package dev.superimg

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertIs

class SuperImgFramePacerTest {
    @Test fun snaps60HzOn120HzDisplay() {
        val pacer = SuperImgFramePacer(framesPerSecond = 60.0)
        val step120 = 1.0 / 120.0
        val slots = (0 until 10).mapNotNull { tick ->
            pacer.nextSlot(100.0 + tick * step120)
        }
        assertEquals(listOf(0, 1, 2, 3, 4), slots)
    }

    @Test fun skipsAheadOnLateDeadlineWithoutCatchUp() {
        val pacer = SuperImgFramePacer(framesPerSecond = 60.0)
        assertEquals(0, pacer.nextSlot(10.0))
        assertEquals(5, pacer.nextSlot(10.0 + 5.0 / 60.0))
        assertNull(pacer.nextSlot(10.0 + 5.0 / 60.0))
        assertNull(pacer.nextSlot(Double.NaN))
    }

    @Test fun renderGateCoalescesAndBoundsInFlight() {
        val gate = SuperImgRenderGate<Int>(maxInFlight = 2)

        assertEquals(SuperImgRenderGate.SubmitOutcome.Start(1), gate.submit(1))
        assertEquals(SuperImgRenderGate.SubmitOutcome.Coalesced(null), gate.submit(2))
        assertEquals(SuperImgRenderGate.SubmitOutcome.Coalesced(2), gate.submit(3))

        // Worker checks for a fresher coalesced ticket before drawing.
        assertEquals(3, gate.takePending())
        assertNull(gate.takePending())

        gate.beginWork()
        assertEquals(1, gate.inFlightCount)

        // New tick arrives while worker is still active.
        assertEquals(SuperImgRenderGate.SubmitOutcome.Coalesced(null), gate.submit(4))
        assertEquals(SuperImgRenderGate.NextOutcome.Next(4), gate.finishWorkerTurn())

        gate.beginWork()
        assertEquals(2, gate.inFlightCount)

        // Queue another tick while at maxInFlight; finishing turn drops it cleanly.
        assertEquals(SuperImgRenderGate.SubmitOutcome.Coalesced(null), gate.submit(5))
        assertEquals(SuperImgRenderGate.NextOutcome.DroppedInFlight(5), gate.finishWorkerTurn())

        // While maxInFlight is reached and worker is idle, submits return InFlight.
        assertIs<SuperImgRenderGate.SubmitOutcome.InFlight>(gate.submit(6))

        gate.endWork()
        assertEquals(1, gate.inFlightCount)
        assertEquals(SuperImgRenderGate.SubmitOutcome.Start(7), gate.submit(7))
        assertEquals(SuperImgRenderGate.NextOutcome.Idle, gate.finishWorkerTurn())
    }
}
