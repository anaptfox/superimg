//! End-to-end verification script for Lantern Fox:
//!   1. `verify()` with `FOX_STATE_MACHINE` linting + contact sheet across 16:9 and 9:16
//!   2. `recordPath()` deterministic video verification + mid-flight interruption pose check
//!   3. `diffTrajectories()` causal isolation check (warmth change leaves fox geometry untouched)
//!   4. `generateInputBindings()` for TypeScript, Swift, and Kotlin
//!   5. `DisplayList v1` native portability + `SIDL` v1 binary round-trip & size ratio

import assert from "node:assert/strict";
import {
  decodeDisplayListBinary,
  diffTrajectories,
  encodeDisplayListBinary,
  generateInputBindings,
  verify,
} from "@foxworth/superimg/runtime";
import { evaluateStateMachine } from "@foxworth/superimg/stdlib";
import { checkNativePortability, lowerDisplayList } from "../../../packages/superimg-stdlib/dist/tree/index.js";
import lanternFox, {
  DEMO_STATE_EVENTS,
  FOX_STATE_MACHINE,
  LANTERN_FOX_INPUTS,
  recordedLanternFoxVideo,
} from "./lantern-fox.media.js";

// 1. Unified verify() across 16:9 and 9:16 + state machine lint + contact sheet
const report16x9 = verify(lanternFox, {
  stateMachines: [FOX_STATE_MACHINE],
  contactSheet: true,
});
assert.equal(report16x9.ok, true, `16:9 verify failed: ${JSON.stringify(report16x9.findings)}`);
assert.ok(report16x9.contactSheet && report16x9.contactSheet.sampleCount > 0, "Expected contact sheet samples");

const report9x16 = verify(lanternFox, {
  size: { width: 1080, height: 1920 },
  stateMachines: [FOX_STATE_MACHINE],
});
assert.equal(report9x16.ok, true, `9:16 verify failed: ${JSON.stringify(report9x16.findings)}`);

// 2. recordPath() deterministic video + mid-flight interruption continuity check
const recordedReport = verify(recordedLanternFoxVideo, {
  stateMachines: [FOX_STATE_MACHINE],
});
assert.equal(recordedReport.ok, true, `recordPath verify failed: ${JSON.stringify(recordedReport.findings)}`);

const beforeInterrupt = evaluateStateMachine(FOX_STATE_MACHINE, DEMO_STATE_EVENTS, 3.27);
const atInterrupt = evaluateStateMachine(FOX_STATE_MACHINE, DEMO_STATE_EVENTS, 3.29);
const poseJump = Math.abs((atInterrupt.values.tailPuff ?? 0) - (beforeInterrupt.values.tailPuff ?? 0));
assert.ok(poseJump < 0.15, `Expected smooth mid-flight interruption, got jump ${poseJump}`);

// 3. Causal isolation: toggling lantern warmth should update lantern-callout text while leaving fox geometry stationary
const warmLow = { ...lanternFox, sample: { ...LANTERN_FOX_INPUTS.defaults(), warmth: 0.25 } };
const warmHigh = { ...lanternFox, sample: { ...LANTERN_FOX_INPUTS.defaults(), warmth: 0.95 } };
const diff = diffTrajectories(warmLow, warmHigh);
const foxMoved = diff.changes.filter((c) => c.entity === "fox" && c.kind === "moved");
assert.equal(foxMoved.length, 0, `Expected fox to stay stationary when warmth changes, got: ${JSON.stringify(foxMoved)}`);

// 4. Multi-language ViewModel codegen (TS / Swift / Kotlin)
const tsCode = generateInputBindings(lanternFox, { lang: "ts", name: "LanternFox" });
const swiftCode = generateInputBindings(lanternFox, { lang: "swift", name: "LanternFox" });
const kotlinCode = generateInputBindings(lanternFox, { lang: "kotlin", name: "LanternFox" });
assert.ok(tsCode.includes("export interface LanternFoxInputs"), "Missing TS interface");
assert.ok(swiftCode.includes("public struct LanternFoxInputs"), "Missing Swift struct");
assert.ok(kotlinCode.includes("data class LanternFoxInputs"), "Missing Kotlin data class");

// 5. DisplayList v1 native portability + SIDL v1 binary round-trip
const sampleTree = lanternFox.render({
  width: 1280,
  height: 720,
  fps: 30,
  frame: 96,
  progress: 96 / 240,
  duration: 8,
  timeline: { frame: 96, seconds: 3.2, progress: 96 / 240, durationSeconds: 8, fps: 30 },
  data: LANTERN_FOX_INPUTS.defaults(),
  reducedMotion: false,
  director: (phases: Record<string, unknown> = {}) => {
    const names = Object.keys(phases);
    return {
      in: () => 1,
      at: () => 1,
      active: (name: string) => names.includes(name),
    } as never;
  },
} as never);

const portability = checkNativePortability(sampleTree);
assert.equal(
  portability.portable,
  true,
  `Expected portable=true, reasons: ${JSON.stringify(portability.reasons)}`,
);

const displayList = lowerDisplayList(sampleTree, { width: 1280, height: 720 });
const jsonBytes = new TextEncoder().encode(JSON.stringify(displayList)).byteLength;
const binBytes = encodeDisplayListBinary(displayList);
const decoded = decodeDisplayListBinary(binBytes);
assert.equal(decoded.ops.length, displayList.ops.length, "SIDL binary op count mismatch");
const hasTrimOp = decoded.ops.some(
  (op) => op.kind === "path" && (op.trimEnd !== undefined || op.trimOffset !== undefined),
);
const hasFeatherOp = decoded.ops.some((op) => typeof op.feather === "number" && op.feather > 0);
assert.equal(hasTrimOp, true, "Expected trimStart/trimEnd/trimOffset in decoded DisplayList");
assert.equal(hasFeatherOp, true, "Expected feather glow in decoded DisplayList");

console.log(
  JSON.stringify(
    {
      showcase: "lantern-fox",
      verify16x9: { ok: report16x9.ok, entities: report16x9.trajectories.length, samples: report16x9.contactSheet?.sampleCount },
      verify9x16: { ok: report9x16.ok, entities: report9x16.trajectories.length },
      recordedPath: { ok: recordedReport.ok, midFlightPoseJump: Number(poseJump.toFixed(4)) },
      causalDiff: { foxMovedOnWarmthChange: foxMoved.length, totalChanges: diff.changes.length },
      codegenBytes: { ts: tsCode.length, swift: swiftCode.length, kotlin: kotlinCode.length },
      nativeDisplayList: {
        nativePortable: portability.portable,
        ops: decoded.ops.length,
        jsonBytes,
        sidlBinaryBytes: binBytes.byteLength,
        ratio: Number((binBytes.byteLength / jsonBytes).toFixed(3)),
        hasTrimOp,
        hasFeatherOp,
      },
    },
    null,
    2,
  ),
);
