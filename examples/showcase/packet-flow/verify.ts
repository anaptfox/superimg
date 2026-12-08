//! End-to-end verification script for Packet Flow:
//!   1. `verify()` across 16:9, 1:1, and 9:16 editions — asserting zero overlap/clip errors
//!   2. `recordPath()` deterministic walkthrough verification
//!   3. `diffTrajectories()` comparing healthy vs forced failover
//!   4. `generateInputBindings()` for TS / Swift / Kotlin
//!   5. `DisplayList v1` native portability + `SIDL` v1 binary round-trip

import assert from "node:assert/strict";
import {
  decodeDisplayListBinary,
  diffTrajectories,
  encodeDisplayListBinary,
  generateInputBindings,
  verify,
} from "@foxworth/superimg/runtime";
import { checkNativePortability, lowerDisplayList } from "../../../packages/superimg-stdlib/dist/tree/index.js";
import packetFlow, {
  NETWORK_STATE_MACHINE,
  PACKET_FLOW_INPUTS,
  recordedPacketFlowVideo,
} from "./packet-flow.media.js";

const editions = [
  { name: "16:9", size: { width: 1280, height: 720 } },
  { name: "1:1", size: { width: 1080, height: 1080 } },
  { name: "9:16", size: { width: 1080, height: 1920 } },
] as const;

const editionSummary: Record<string, { ok: boolean; entities: number; overlapErrors: number; clipErrors: number }> = {};

for (const ed of editions) {
  const report = verify(packetFlow, {
    size: ed.size,
    stateMachines: [NETWORK_STATE_MACHINE],
    contactSheet: ed.name === "16:9",
  });
  const overlapErrors = report.findings.filter((f) => f.code === "TEMPORAL_UNINTENDED_OVERLAP" && f.severity === "error").length;
  const clipErrors = report.findings.filter((f) => f.code === "TEMPORAL_EDGE_CLIP" && f.severity === "error").length;
  assert.equal(report.ok, true, `${ed.name} verify failed: ${JSON.stringify(report.findings)}`);
  assert.equal(overlapErrors, 0, `${ed.name} had overlap errors`);
  assert.equal(clipErrors, 0, `${ed.name} had edge clip errors`);
  editionSummary[ed.name] = {
    ok: report.ok,
    entities: report.trajectories.length,
    overlapErrors,
    clipErrors,
  };
}

const recordedReport = verify(recordedPacketFlowVideo, {
  stateMachines: [NETWORK_STATE_MACHINE],
});
assert.equal(recordedReport.ok, true, `recordedPath failed: ${JSON.stringify(recordedReport.findings)}`);

// Causal diff: healthy vs failover should keep header stationary while updating failover state
const healthyMedia = { ...packetFlow, sample: { ...PACKET_FLOW_INPUTS.defaults(), failover: false } };
const failoverMedia = { ...packetFlow, sample: { ...PACKET_FLOW_INPUTS.defaults(), failover: true } };
const diff = diffTrajectories(healthyMedia, failoverMedia);
const headerMoved = diff.changes.filter((c) => c.entity === "packet-header" && c.kind === "moved");
assert.equal(headerMoved.length, 0, "Expected header lockup to stay stationary under failover");

const tsCode = generateInputBindings(packetFlow, { lang: "ts", name: "PacketFlow" });
const swiftCode = generateInputBindings(packetFlow, { lang: "swift", name: "PacketFlow" });
const kotlinCode = generateInputBindings(packetFlow, { lang: "kotlin", name: "PacketFlow" });
assert.ok(tsCode.includes("export interface PacketFlowInputs"));
assert.ok(swiftCode.includes("public struct PacketFlowInputs"));
assert.ok(kotlinCode.includes("data class PacketFlowInputs"));

const sampleTree = packetFlow.render({
  width: 1280,
  height: 720,
  fps: 30,
  frame: 105,
  progress: 105 / 240,
  duration: 8,
  timeline: { frame: 105, seconds: 3.5, progress: 105 / 240, durationSeconds: 8, fps: 30 },
  data: PACKET_FLOW_INPUTS.defaults(),
  reducedMotion: false,
  director: () => ({ in: () => 1, at: () => 1, active: () => true }) as never,
} as never);

const portability = checkNativePortability(sampleTree);
assert.equal(portability.portable, true, `Expected portable=true: ${JSON.stringify(portability.reasons)}`);
const dl = lowerDisplayList(sampleTree, { width: 1280, height: 720 });
const jsonBytes = new TextEncoder().encode(JSON.stringify(dl)).byteLength;
const binBytes = encodeDisplayListBinary(dl);
const decoded = decodeDisplayListBinary(binBytes);
assert.equal(decoded.ops.length, dl.ops.length);

console.log(
  JSON.stringify(
    {
      showcase: "packet-flow",
      editions: editionSummary,
      recordedPath: { ok: recordedReport.ok, entities: recordedReport.trajectories.length },
      causalDiff: { headerMoved: headerMoved.length, totalChanges: diff.changes.length },
      codegenBytes: { ts: tsCode.length, swift: swiftCode.length, kotlin: kotlinCode.length },
      nativeDisplayList: {
        nativePortable: portability.portable,
        ops: decoded.ops.length,
        jsonBytes,
        sidlBinaryBytes: binBytes.byteLength,
        ratio: Number((binBytes.byteLength / jsonBytes).toFixed(3)),
      },
    },
    null,
    2,
  ),
);
