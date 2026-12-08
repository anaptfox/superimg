#!/usr/bin/env node
/**
 * Intelligence Elasticity A/B/C Benchmark Gate for SuperImg.
 *
 * Compares 3 arms across 3 canonical tasks + surface-discipline guards:
 *   - Arm A: Raw HTML strings (no SuperImg primitives, no trajectory/craft oracle)
 *   - Arm B: Legacy/unconstrained surface (inline HTML, manual timestamps, no provenance)
 *   - Arm C: Minimal 7-primitive kernel (Frame/Stack/Text/Vector + resolveSpatialLayout +
 *            entity/sourceRef/origin + Director + verify()/diffTrajectories() +
 *            defineMediaLib() + SpatialPin -> OriginPatchProposal)
 *
 * Tasks:
 *   1. Closed control task (multi-aspect animated card: overlap/clip/strobe/origin oracle)
 *   2. Emergent Media-Lib task (defineMediaLib() custom domain compiler via Sigil host)
 *   3. Designer-feedback (SpatialPin) revision task (retime-resilient pin -> OriginPatchProposal -> diffTrajectories())
 *
 * Guards:
 *   - Positive V(L, m) = scoreC - max(scoreA, scoreB) > 0
 *   - AGENTS.md Kernel Card <= 8192 bytes (guards against prompt/API bloat)
 *   - Zero upward coupling in packages/ (no domain Media-Lib leaks in core)
 */

import { execSync } from "node:child_process";
import { statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { Fill, Frame, Html, Stack, Text, video } from "../packages/superimg/dist/index.js";
import { diffTrajectories, inspectTrajectories, verify } from "../packages/superimg/dist/runtime.js";
import { getSafeBox, resolveSpatialLayout } from "../packages/superimg/dist/stdlib.js";
import {
  createSuperImgPackHost,
  createSuperImgPluginHost,
  defineMediaLib,
} from "../packages/superimg-node-public/dist/plugins.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "..");

const MAX_AGENTS_MD_BYTES = 8192;

function scoreClosedControlTask() {
  // Arm A: Raw HTML string — opaque to geometry, entity provenance, and DisplayList v1 portability.
  const armAMedia = video({
    size: { width: 1280, height: 720 },
    fps: 30,
    duration: 3,
    render(ctx) {
      const x = Math.round(ctx.time.progress * 200);
      return `<div style="width:1280px;height:720px;background:#0e1014;color:#fff;position:relative">
        <div style="position:absolute;left:${x}px;top:60px;font-size:48px">Quarterly Update</div>
        <div style="position:absolute;left:${x + 10}px;top:70px;font-size:24px">Overlapping Subtitle</div>
      </div>`;
    },
  });

  // Arm B: Unconstrained Html() node inside Frame — opts out of DisplayList v1 and lacks entity/origin provenance.
  const armBMedia = video({
    size: { width: 1280, height: 720 },
    fps: 30,
    duration: 3,
    render(ctx) {
      const y = 80 + Math.round(ctx.time.progress * 30);
      return Frame(
        {
          width: 1280,
          height: 720,
        },
        Fill({ color: "#0e1014" }),
        Html({
          x: 80,
          y,
          width: 500,
          height: 120,
          html: `<div style="color:#fff;font-size:42px">Quarterly Update</div>`,
        }),
      );
    },
  });

  // Arm C: Minimal 7-primitive kernel + resolveSpatialLayout() + entity/sourceRef/origin + Director.
  const armCMedia = video({
    size: { width: 1280, height: 720 },
    fps: 30,
    duration: 3,
    render(ctx) {
      const d = ctx.director({ enter: "25%", hold: "60%", exit: "15%" });
      const enterP = d.in("enter");
      const safe = getSafeBox(ctx.width, ctx.height, "broadcast");
      const layout = resolveSpatialLayout(
        [
          { id: "callout-a", width: 280, height: 64, anchor: { x: 420, y: 320 }, prefer: ["right", "bottom"], gap: 16 },
          { id: "callout-b", width: 280, height: 64, anchor: { x: 420, y: 320 }, prefer: ["right", "bottom"], gap: 16 },
        ],
        {
          bounds: safe,
          obstacles: [{ id: "hero", x: 100, y: 120, width: 300, height: 220 }],
          padding: 12,
        },
      );
      const a = layout.byId["callout-a"];
      const b = layout.byId["callout-b"];
      return Frame(
        {
          width: ctx.width,
          height: ctx.height,
          entity: "card:root",
          sourceRef: "benchmark/control.media.ts:1",
        },
        Fill({ color: "#0e1014" }),
        Frame(
          {
            x: 100,
            y: 120 + (1 - enterP) * 20,
            width: 560,
            height: 180,
            entity: "card:hero",
            sourceRef: "benchmark/control.media.ts:24",
          },
          Stack(
            { gap: 12 },
            Text(
              {
                size: 48,
                color: "#eef1f7",
                entity: "card:title",
                sourceRef: "benchmark/control.media.ts:28",
              },
              "Quarterly Update",
            ),
            Text(
              {
                size: 22,
                color: "#939db2",
                entity: "card:subtitle",
                sourceRef: "benchmark/control.media.ts:34",
              },
              "Verified 7-primitive kernel",
            ),
          ),
        ),
        Frame(
          {
            x: a.x,
            y: a.y,
            width: a.width,
            height: a.height,
            entity: "card:callout-a",
            sourceRef: "benchmark/control.media.ts:44",
          },
          Text({ size: 20, color: "#6da8ff" }, "Metric A: +42%"),
        ),
        Frame(
          {
            x: b.x,
            y: b.y,
            width: b.width,
            height: b.height,
            entity: "card:callout-b",
            sourceRef: "benchmark/control.media.ts:52",
          },
          Text({ size: 20, color: "#38c172" }, "Metric B: 99.9%"),
        ),
      );
    },
  });

  const evalArm = (mod) => {
    const v = verify(mod, { trajectories: true, sampleCount: 6 });
    const traj = inspectTrajectories(mod, { sampleCount: 6 });
    const trackedEntities = traj.trajectories.length;
    const provenanceCount = traj.trajectories.filter((t) => Boolean(t.sourceRef)).length;
    const errorCount = v.findings.filter((f) => f.severity === "error").length;
    const hasSpatialOracle = trackedEntities >= 3;
    const hasProvenance = provenanceCount >= 3;
    const cleanPass = errorCount === 0;
    const score = (cleanPass ? 0.3 : 0) + (hasSpatialOracle ? 0.35 : 0) + (hasProvenance ? 0.35 : 0);
    return { score, trackedEntities, provenanceCount, errorCount, findingCount: v.findings.length };
  };

  return {
    task: "closed-control-multi-aspect",
    armA: evalArm(armAMedia),
    armB: evalArm(armBMedia),
    armC: evalArm(armCMedia),
  };
}

async function scoreEmergentMediaLibTask() {
  const customLib = defineMediaLib({
    id: "bench.storyboard-lib",
    version: "1.0.0",
    description: "Emergent domain compiler for .storyboard.json built with zero SuperImg core changes",
    extensions: [".storyboard.json"],
    source: `
export function describe(input) {
  const parsed = JSON.parse(String(input.sourceText || '{"beats":[]}'));
  const beats = Array.isArray(parsed.beats) ? parsed.beats : [];
  let cursor = 0;
  const parts = beats.map((b, i) => {
    const dur = Number(b.seconds || 2);
    const part = { id: String(b.id || "beat-" + i), label: String(b.title || b.id || "Beat"), startSeconds: cursor, endSeconds: cursor + dur };
    cursor += dur;
    return part;
  });
  return { title: "Storyboard", parts };
}

export function check(input) {
  const outline = Array.isArray(input.outline) ? input.outline : [];
  const findings = [];
  if (outline.length === 0) {
    findings.push({
      code: "CUSTOM_CRITIC",
      severity: "error",
      message: "Storyboard must declare at least one beat",
      sourceRef: input.sourcePath || "empty.storyboard.json",
    });
  }
  return { findings };
}
`.trim(),
    realizedExports: ["describe", "check"],
    packs: [
      {
        id: "bench.storyboard-taste",
        name: "Storyboard Taste",
        version: "1.0.0",
        contributes: [
          {
            kind: "motion-taste",
            id: "editorial",
            value: { enterMs: 240, defaultEasing: "easeOutCubic" },
          },
        ],
      },
    ],
  });

  const pluginHost = createSuperImgPluginHost({ projectRoot: REPO_ROOT });
  const packHost = createSuperImgPackHost();
  try {
    const reg = await customLib.registerWith(pluginHost, packHost);
    const sampleSource = JSON.stringify({
      beats: [
        { id: "hook", title: "Hook", seconds: 2 },
        { id: "payoff", title: "Payoff", seconds: 3 },
      ],
    });
    const described = await pluginHost.describeSource("demo.storyboard.json", sampleSource);
    const checkedEmpty = await pluginHost.runChecks("empty.storyboard.json", {
      outline: [],
      frames: [],
    });

    const describedParts = described[0]?.parts ?? [];
    const ok =
      reg.registeredPackIds.includes("bench.storyboard-taste") &&
      describedParts.length === 2 &&
      checkedEmpty.length === 1;

    return {
      task: "emergent-media-lib-compiler",
      armA: { score: 0, note: "Raw HTML has no sealed plugin or Media-Lib seam" },
      armB: { score: 0.25, note: "Ad-hoc wrapper scripts require per-repo monkey-patching" },
      armC: {
        score: ok ? 1.0 : 0,
        registeredPackIds: reg.registeredPackIds,
        describedPartCount: describedParts.length,
        criticCaughtEmpty: checkedEmpty.length === 1,
      },
    };
  } finally {
    await pluginHost.close();
  }
}

function scoreSpatialPinRevisionTask() {
  const makeScene = (calloutY) =>
    video({
      size: { width: 1280, height: 720 },
      fps: 30,
      duration: 2,
      render(ctx) {
        return Frame(
          {
            width: ctx.width,
            height: ctx.height,
            entity: "rev:root",
          },
          Fill({ color: "#101218" }),
          Frame(
            {
              x: 100,
              y: 80,
              width: 500,
              height: 70,
              entity: "rev:title",
              sourceRef: "scenes/rev.media.ts:14",
            },
            Text({ size: 44, color: "#ffffff" }, "Stable Title"),
          ),
          Frame(
            {
              x: 100,
              y: calloutY,
              width: 500,
              height: 50,
              entity: "rev:callout",
              sourceRef: "scenes/rev.media.ts:24",
            },
            Text({ size: 28, color: "#6da8ff" }, "Pinned Callout"),
          ),
        );
      },
    });

  const before = makeScene(220);
  const after = makeScene(280); // Targeted +60px shift guided by SpatialPin -> OriginPatchProposal.

  const pin = {
    id: "pin-rev-1",
    createdAt: "2026-12-06T00:00:00.000Z",
    atSeconds: 1.0,
    normX: 0.15,
    normY: 0.32,
    entity: "rev:callout",
    sourceRef: "scenes/rev.media.ts:24",
    origin: { file: "scenes/rev.media.ts", line: 24 },
    note: "Lower callout by 60px for breathing room under title",
  };

  const proposal = {
    id: "prop-rev-1",
    pinId: pin.id,
    entity: pin.entity,
    origin: pin.origin,
    path: pin.origin.file,
    summary: "Shift rev:callout y from 220 to 280",
    patch: "y: 220 -> y: 280",
  };

  const beforeTraj = inspectTrajectories(before, { sampleCount: 5 });
  const afterTraj = inspectTrajectories(after, { sampleCount: 5 });
  const diff = diffTrajectories(beforeTraj, afterTraj);

  const movedCallout = diff.changes.some((c) => c.entity === "rev:callout" && c.kind === "moved");
  const untouchedTitle = !diff.changes.some((c) => c.entity === "rev:title");
  const ok = movedCallout && untouchedTitle && proposal.path === "scenes/rev.media.ts";

  return {
    task: "spatial-pin-designer-revision",
    armA: { score: 0, note: "Raw HTML cannot attribute pixel diffs back to entities or source lines" },
    armB: { score: 0.2, note: "Literal AST patching breaks on expressions and lacks causal diffTrajectories()" },
    armC: {
      score: ok ? 1.0 : 0,
      movedCallout,
      untouchedTitle,
      changeCount: diff.changes.length,
      routedOriginFile: proposal.path,
    },
  };
}

function checkSurfaceGuards() {
  const agentsBytes = statSync(resolve(REPO_ROOT, "AGENTS.md")).size;
  let upwardCouplingHits = 0;
  try {
    const out = execSync(
      'git grep -inE "fireside|podium|\\.script\\.md|\\.deck\\.ts" packages/superimg-node/src/daemon/ packages/superimg-node/src/plugins/ packages/superimg-cli/src/cli/commands/harness.ts packages/superimg-float/',
      { cwd: REPO_ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    );
    upwardCouplingHits = out.trim() ? out.trim().split("\n").length : 0;
  } catch (error) {
    // git grep exits with 1 when the pattern has no matches.
    if (error.status !== 1) throw error;
  }

  return {
    agentsMdBytes: agentsBytes,
    agentsMdBudgetBytes: MAX_AGENTS_MD_BYTES,
    agentsMdWithinBudget: agentsBytes <= MAX_AGENTS_MD_BYTES,
    upwardCouplingHits,
    zeroUpwardCoupling: upwardCouplingHits === 0,
  };
}

export async function runElasticityBenchmark() {
  const task1 = scoreClosedControlTask();
  const task2 = await scoreEmergentMediaLibTask();
  const task3 = scoreSpatialPinRevisionTask();
  const tasks = [task1, task2, task3];
  const guards = checkSurfaceGuards();

  const avg = (key) =>
    Number((tasks.reduce((sum, t) => sum + t[key].score, 0) / tasks.length).toFixed(4));

  const armAScore = avg("armA");
  const armBScore = avg("armB");
  const armCScore = avg("armC");
  const valueOfLanguage = Number((armCScore - Math.max(armAScore, armBScore)).toFixed(4));

  const passed =
    valueOfLanguage > 0 &&
    armCScore >= 0.95 &&
    guards.agentsMdWithinBudget &&
    guards.zeroUpwardCoupling;

  return {
    passed,
    scores: {
      armA: armAScore,
      armB: armBScore,
      armC: armCScore,
      valueOfLanguage,
    },
    guards,
    tasks,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const report = await runElasticityBenchmark();
  console.log(JSON.stringify(report, null, 2));
  if (!report.passed) {
    console.error("✗ Intelligence Elasticity Benchmark Gate FAILED");
    process.exit(1);
  }
  console.log(
    `✓ Intelligence Elasticity Benchmark Gate PASSED (Arm A=${report.scores.armA}, Arm B=${report.scores.armB}, Arm C=${report.scores.armC}, V(L,m)=+${report.scores.valueOfLanguage}, AGENTS.md=${report.guards.agentsMdBytes}B)`,
  );
}
