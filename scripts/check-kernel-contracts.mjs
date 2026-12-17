#!/usr/bin/env node
/** Deterministic library contract checks. No model or human preference scores. */
import { execSync } from "node:child_process";
import { statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { Fill, Frame, Stack, Text, video } from "../packages/superimg/dist/index.js";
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

function checkLayout() {
  const media = video({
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

  const report = verify(media, { trajectories: true, sampleCount: 6 });
  const sample = inspectTrajectories(media, { sampleCount: 6 });
  const trackedEntities = sample.trajectories.length;
  const provenanceCount = sample.trajectories.filter(t => t.sourceRef).length;
  return {
    task: "layout",
    passed: report.ok && sample.sampleCount === 6 && trackedEntities >= 3 && provenanceCount >= 3,
    trackedEntities, provenanceCount, sampleCount: sample.sampleCount,
  };
}

async function checkMediaLib() {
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
      task: "media-library",
      passed: ok,
      registeredPackIds: reg.registeredPackIds,
      describedPartCount: describedParts.length,
      criticCaughtEmpty: checkedEmpty.length === 1,
    };
  } finally {
    await pluginHost.close();
  }
}

function checkRevision() {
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

  const diff = diffTrajectories(makeScene(220), makeScene(280), { sampleCount: 5 });
  const moved = diff.changes.filter(c => c.entity === "rev:callout" && c.kind === "moved");
  const passed = diff.status === "changed" && diff.matched.length === 5 &&
    diff.changes.length === 5 && moved.length === 5 &&
    moved.every(c => c.dx === 0 && c.dy === 60 && c.sourceRef === "scenes/rev.media.ts:24") &&
    diff.before.trajectories.some(t => t.entity === "rev:title" && t.samples.length === 5);
  return { task: "callout-revision", passed, changedSamples: moved.length };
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

export async function checkKernelContracts() {
  const tasks = [checkLayout(), await checkMediaLib(), checkRevision()];
  const guards = checkSurfaceGuards();
  const passed = tasks.every(t => t.passed) && guards.agentsMdWithinBudget && guards.zeroUpwardCoupling;
  return { passed, guards, tasks };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const report = await checkKernelContracts();
  console.log(JSON.stringify(report, null, 2));
  if (!report.passed) process.exitCode = 1;
}
