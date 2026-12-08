//! End-to-end verification script for Field Note Studio:
//!   1. `prepareProjectExtensions()` loads `superimg.config.ts`, validates the
//!      bundled Sigil data-only pack, and registers the domain `CraftCritic`.
//!   2. `verify(before, { critics, contactSheet: true })` validates editorial craft.
//!   3. Simulates a designer `SpatialPin` -> `OriginPatchProposal` revision on
//!      `note-metric-card` (`badgeOffsetY: 0 -> 28`, metric copy refresh).
//!   4. `diffTrajectories(before, after)` proves causal edit isolation:
//!      only `note-metric-card` moved/changed while `note-headline` and `note-summary` stayed fixed!
//!   5. Verifies `DisplayList v1` native portability + `SIDL` v1 binary round-trip.

import assert from "node:assert/strict";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  decodeDisplayListBinary,
  diffTrajectories,
  encodeDisplayListBinary,
  verify,
} from "@foxworth/superimg/runtime";
import type { OriginPatchProposal, SpatialPin } from "@foxworth/superimg/protocol";
import { prepareProjectExtensions } from "@superimg/node/config";
import { themeTokensKind } from "@superimg/node/plugins";
import { checkNativePortability, lowerDisplayList } from "../../../packages/superimg-stdlib/dist/tree/index.js";
import revisedSpecRaw from "./specs/v02-launch.revised.note.json" with { type: "json" };
import beforeMedia, { compileFieldNote, FIELD_NOTE_INPUTS } from "./field-note.media.js";
import type { FieldNoteSpec } from "./compiler.js";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)));

// 1. Load superimg.config.ts + validate Sigil pack + collect domain CraftCritics
const extensions = await prepareProjectExtensions(projectRoot);
try {
  assert.ok(extensions.loaded.configPath?.endsWith("superimg.config.ts"), "Expected superimg.config.ts to load");
  assert.equal(extensions.critics.length, 1, "Expected 1 Media Lib CraftCritic");
  const obsidianEntry = extensions.packRegistry.get(themeTokensKind, "obsidian");
  assert.ok(obsidianEntry?.value, "Expected Sigil `obsidian` theme-tokens pack contribution");

  // 2. Verify initial compiled film with domain CraftCritic + contact sheet
  const beforeReport = verify(beforeMedia, {
    critics: extensions.critics,
    contactSheet: true,
  });
  assert.equal(beforeReport.ok, true, `Initial verify failed: ${JSON.stringify(beforeReport.findings)}`);

  // 3. Designer SpatialPin + OriginPatchProposal targeting the metric card in `.note.json`
  const pin: SpatialPin = {
    id: "pin-metric-drop-28",
    createdAt: "2026-12-07T00:00:00.000Z",
    author: "designer",
    atSeconds: 2.5,
    normX: 0.78,
    normY: 0.49,
    entity: "note-metric-card",
    sourceRef: "examples/showcase/field-note-studio/specs/v02-launch.note.json:7",
    origin: {
      file: "examples/showcase/field-note-studio/specs/v02-launch.note.json",
      line: 7,
      blockId: "badgeOffsetY",
    },
    note: "Nudge metric card down 28px to align optically with the summary copy and update ratio to 2.7x.",
    suggestedDelta: { dy: 28, text: "2.7x smaller" },
  };

  const proposal: OriginPatchProposal = {
    id: "patch-metric-drop-28",
    pinId: pin.id,
    entity: pin.entity,
    origin: pin.origin,
    path: "examples/showcase/field-note-studio/specs/v02-launch.note.json",
    summary: "Set badgeOffsetY=28 and update metricValue to 2.7x smaller",
    patch: JSON.stringify({ metricValue: "2.7x smaller", badgeOffsetY: 28 }),
  };

  // 4. Compile revised `.note.json` and run causal trajectory diff
  const afterMedia = compileFieldNote(revisedSpecRaw as FieldNoteSpec, {
    sourceFile: "examples/showcase/field-note-studio/specs/v02-launch.revised.note.json",
  });
  const afterReport = verify(afterMedia, { critics: extensions.critics });
  assert.equal(afterReport.ok, true, `Revised verify failed: ${JSON.stringify(afterReport.findings)}`);

  const diff = diffTrajectories(beforeMedia, afterMedia);
  const metricMoves = diff.changes.filter((c) => c.entity === "note-metric-card" && c.kind === "moved");
  const headlineMoves = diff.changes.filter((c) => c.entity === "note-headline" && c.kind === "moved");
  const summaryMoves = diff.changes.filter((c) => c.entity === "note-summary" && c.kind === "moved");

  assert.ok(metricMoves.length > 0, `Expected note-metric-card to move, got changes: ${JSON.stringify(diff.changes)}`);
  assert.ok(Math.abs((metricMoves[0]!.dy ?? 0) - 28) <= 1, `Expected dy≈28px, got ${metricMoves[0]!.dy}`);
  assert.equal(headlineMoves.length, 0, "Expected note-headline to stay untouched (0px moved)");
  assert.equal(summaryMoves.length, 0, "Expected note-summary to stay untouched (0px moved)");

  // 5. Native DisplayList portability + SIDL binary round-trip
  const sampleTree = afterMedia.render({
    width: 1280,
    height: 720,
    fps: 30,
    frame: 60,
    progress: 60 / 180,
    duration: 6,
    timeline: { frame: 60, seconds: 2.0, progress: 60 / 180, durationSeconds: 6, fps: 30 },
    data: FIELD_NOTE_INPUTS.defaults(),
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
        showcase: "field-note-studio",
        configLoaded: true,
        sigilPackTokens: Object.keys(obsidianEntry.value.colors ?? {}),
        criticsRegistered: extensions.critics.length,
        beforeVerify: { ok: beforeReport.ok, samples: beforeReport.contactSheet?.sampleCount },
        afterVerify: { ok: afterReport.ok },
        spatialPinRevision: {
          pinId: pin.id,
          proposalId: proposal.id,
          metricCardDy: metricMoves[0]!.dy,
          headlineMoved: headlineMoves.length,
          summaryMoved: summaryMoves.length,
          causalIsolationVerified: headlineMoves.length === 0 && summaryMoves.length === 0,
        },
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
} finally {
  await extensions.dispose();
}
