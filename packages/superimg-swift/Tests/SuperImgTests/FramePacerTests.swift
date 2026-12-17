import Testing
import SuperImg

struct FramePacerTests {
    @Test func doubleRefreshDoesNotRepeatSourceFrames() {
        var clock = SuperImgFramePacer(framesPerSecond: 60)
        let frames = (0..<7200).compactMap { clock.nextSlot(targetTimestamp: 100000 + Double($0)/120) }
        #expect(frames == Array(0..<3600))
    }

    @Test func skippedCallbacksNeverBuildABacklog() {
        var clock = SuperImgFramePacer(framesPerSecond: 120)
        #expect(clock.nextSlot(targetTimestamp: .nan) == nil)
        #expect(clock.nextSlot(targetTimestamp: 11) == 0)
        #expect(clock.nextSlot(targetTimestamp: 11.05) == 6)
        #expect(clock.nextSlot(targetTimestamp: 11.04) == nil)
        #expect(clock.nextSlot(targetTimestamp: 11.05) == nil)
        #expect(clock.nextSlot(targetTimestamp: 14) == 360)
    }

    @Test func renderGateCoalescesToNewestAndBoundsInFlight() {
        let gate = SuperImgRenderGate<Int>(maxInFlight: 2)

        guard case .start(let first) = gate.submit(0) else {
            Issue.record("Expected first ticket to start")
            return
        }
        #expect(first == 0)

        // While worker is active, multiple incoming ticks coalesce to the newest slot.
        guard case .coalesced(let r1) = gate.submit(1) else {
            Issue.record("Expected coalesced while active")
            return
        }
        #expect(r1 == nil)
        guard case .coalesced(let r2) = gate.submit(2) else {
            Issue.record("Expected second coalesced ticket")
            return
        }
        #expect(r2 == 1)

        // Worker can upgrade directly to the newest pending ticket after a wait.
        #expect(gate.takePending() == 2)
        #expect(gate.takePending() == nil)

        // Commit two GPU command buffers and verify maxInFlight blocks a third.
        gate.beginGPUWork()
        guard case .idle = gate.finishWorkerTurn() else {
            Issue.record("Expected idle after draining pending")
            return
        }

        guard case .start(let third) = gate.submit(3) else {
            Issue.record("Expected third ticket to start with 1 in flight")
            return
        }
        #expect(third == 3)
        gate.beginGPUWork()
        #expect(gate.inFlightCount == 2)

        // Queue one while active, then finish turn while still at maxInFlight -> droppedInFlight.
        guard case .coalesced(nil) = gate.submit(4) else {
            Issue.record("Expected ticket 4 to coalesce")
            return
        }
        guard case .droppedInFlight(let dropped) = gate.finishWorkerTurn() else {
            Issue.record("Expected droppedInFlight when GPU queue is full")
            return
        }
        #expect(dropped == 4)

        // Idle worker with 2 in flight rejects new ticks immediately.
        guard case .inFlight = gate.submit(5) else {
            Issue.record("Expected inFlight rejection")
            return
        }

        // GPU completion frees a slot immediately without leaving worker stuck.
        gate.endGPUWork()
        #expect(gate.inFlightCount == 1)
        guard case .start(let resumed) = gate.submit(6) else {
            Issue.record("Expected ticket 6 to start after GPU completion")
            return
        }
        #expect(resumed == 6)
        gate.endGPUWork()
        #expect(gate.inFlightCount == 0)
        _ = gate.finishWorkerTurn()
    }
}
