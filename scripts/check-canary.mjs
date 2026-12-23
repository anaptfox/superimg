#!/usr/bin/env node
/**
 * Downstream packed-tarball canary: extracts `dist-release/foxworth-superimg-*.tgz`
 * into an isolated consumer directory and verifies strict TypeScript compilation
 * plus Node runtime execution across Fireside-style JSON-IR and Podium-style
 * Program authoring patterns.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "..");
// SUPERIMG_CANARY_DIR checks archives packed elsewhere without replacing dist-release/.
const distReleaseDir = process.env.SUPERIMG_CANARY_DIR ? resolve(process.env.SUPERIMG_CANARY_DIR) : join(repoRoot, "dist-release");

if (!existsSync(distReleaseDir)) {
  throw new Error(`Missing ${distReleaseDir}. Run \`just pack-release\` first.`);
}

const superimgTgz = readdirSync(distReleaseDir).find((name) =>
  /^foxworth-superimg-\d.*\.tgz$/u.test(name),
);
if (!superimgTgz) {
  throw new Error(`No foxworth-superimg-*.tgz found in ${distReleaseDir}.`);
}
const tarballPath = join(distReleaseDir, superimgTgz);
const tscBin = join(repoRoot, "node_modules", ".bin", "tsc");

const workDir = mkdtempSync(join(tmpdir(), "superimg-canary-"));
try {
  const pkgTarget = join(workDir, "node_modules", "@foxworth", "superimg");
  mkdirSync(pkgTarget, { recursive: true });
  execFileSync("tar", ["-xzf", tarballPath, "-C", pkgTarget, "--strip-components=1"], {
    stdio: "pipe",
  });

  // Expose ONLY declared runtime dependencies from the workspace store so the canary
  // stays 100% offline/fast while still catching any undeclared runtime import!
  const packedPkg = JSON.parse(readFileSync(join(pkgTarget, "package.json"), "utf8"));
  const superimgNodeModules = join(repoRoot, "packages", "superimg", "node_modules");
  for (const depName of Object.keys(packedPkg.dependencies ?? {})) {
    const source = existsSync(join(superimgNodeModules, depName))
      ? join(superimgNodeModules, depName)
      : join(repoRoot, "node_modules", depName);
    if (!existsSync(source)) {
      throw new Error(`Declared runtime dependency "${depName}" missing from workspace node_modules`);
    }
    const dest = join(workDir, "node_modules", depName);
    mkdirSync(dirname(dest), { recursive: true });
    symlinkSync(source, dest);
  }

  writeFileSync(
    join(workDir, "package.json"),
    JSON.stringify({ name: "superimg-canary-consumer", private: true, type: "module" }, null, 2),
  );

  const consumerTs = join(workDir, "consumer.ts");
  writeFileSync(
    consumerTs,
    `import {
  video,
  image,
  definePixels,
  Raster,
  RasterSurface,
  Frame,
  Fill,
  Stack,
  Text,
  Vector,
  vector,
  measureVectorBounds,
  defineInputs,
  input,
  type AudioMixOptions,
  type MediaBlendMode,
  type MediaChild,
  type MediaNode,
  type ResolveFn,
} from "@foxworth/superimg";
import { sequence, time, programTransitions, retime, positionAt, replayPositions } from "@foxworth/superimg/compose";
import {
  easeOutUi,
  stagger,
  resolveSpatialLayout,
  defineStateMachine,
  evaluateStateMachine,
  morphPath,
} from "@foxworth/superimg/stdlib";
import { createRenderer, renderToHtml, renderStillHtml } from "@foxworth/superimg/runtime/html";
import { Code } from "@foxworth/superimg/code";
import {
  SUPERIMG_PROTOCOL_VERSION,
  SUPERIMG_HARNESS_OPERATIONS,
  describeCapabilities,
  type OutlinePart,
  type SpatialPin,
  type SuperImgProtocolEnvelope,
} from "@foxworth/superimg/protocol";
import { createMemoryTakeStore } from "@foxworth/superimg/review";
import {
  extractOutlineParts,
  inspectMotion,
  planOutputs,
  inspectTrajectories,
  diffTrajectories,
  renderContactSheet,
  checkCraft, changedRanges,
  checkEdit,
  verify,
  generateInputBindings,
  encodeDisplayListBinary,
  decodeDisplayListBinary,
} from "@foxworth/superimg/runtime";
import { assertEdit, expectMedia } from "@foxworth/superimg/testing";
import { IndexedRaster, pixels, sprite, type PixelDefinition } from "@foxworth/superimg/pixel";
import { lowerDisplayList, displayListToSvg, validateDisplayListFrame } from "@foxworth/superimg/display-list";
import { superimgHostVite } from "@foxworth/superimg/vite";
import { defineInteractive, recordPath } from "@foxworth/superimg/interactive";

import { rough } from "@foxworth/superimg/stdlib/rough";
import { code } from "@foxworth/superimg/stdlib/code";
import { date } from "@foxworth/superimg/stdlib/date";
import { viz } from "@foxworth/superimg/stdlib/viz";
import { katex } from "@foxworth/superimg/stdlib/katex";
import { mermaidPack } from "@foxworth/superimg/stdlib/mermaid";
import { lottiePack } from "@foxworth/superimg/stdlib/lottie";
const preview = createRenderer({ packs: [rough, date, code, viz, katex, mermaidPack, lottiePack] });
const drawing = video({
  duration: "1s", requires: { stdlib: ["rough"] }, sample: { title: "Ink" },
  render({ std: s, data }) {
    const ink = s.svg.rough.path("M0 0 L100 0 L100 50 Z", { seed: 7 });
    return Text({}, data.title + ink.length);
  },
});
const drawingHtml = preview.poster(drawing, { at: { seconds: 0.25 }, data: { title: "Test" } });
if (!preview.check(drawing).ok || !drawingHtml.includes("Test" + rough.path("M0 0 L100 0 L100 50 Z", { seed: 7 }).length)) {
  throw new Error("Packed synchronous preview failed");
}

const board = pixels(2, 1);
board.stamp(sprite({ rows: [".X"], palette: { ".": "transparent", X: "#ff0000" } }), 0, 0);
const surface = new IndexedRaster(2, 1);
surface.update(board.snapshot());
function bindScreen(player: import("@foxworth/superimg/player").DomPlayer) {
  const release = player.bindRaster("board", surface);
  const captured = player.snapshotFrame();
  release();
  return captured;
}
if (!surface.ready || surface.snapshot().data[1] !== 1 || !surface.toDataURL().startsWith("data:image/png;base64,")) {
  throw new Error("Packed pixel snapshot failed");
}
const grid = lowerDisplayList(RasterSurface({ source: "board", width: 2, height: 1, cell: 3 }));
if (grid.ops.length !== 1 || grid.ops[0]?.kind !== "image" || !grid.ops[0].pixelArt ||
    grid.ops[0].asset !== "board" || surface.rgba().join(",") !== "0,0,0,0,255,0,0,255") {
  throw new Error("Packed pixel resource did not preserve indices or nearest sampling");
}

const sourcePixels: PixelDefinition = definePixels({
  width: 2, height: 1, palette: ["transparent", "#ff0000"],
  prepare: () => ({ ink: 1 }),
  sampleInto({ frame, data, width }, prepared) { data[frame % width] = prepared.ink; },
});
const sampler = sourcePixels.createSampler();
const plane = new Uint8Array(2);
sampler.sampleInto(0, plane);
sampler.sampleInto(1, plane);
if (plane.join() !== "0,1" || Raster({ ...sampler.snapshot(1), cell: 1 }).props.src !== surface.toDataURL()) {
  throw new Error("Packed procedural samples disagree with the live raster");
}

// 1. Type-level checks: vector.* assignability, MediaBlendMode, ResolveFn, AudioMixOptions
const blend: MediaBlendMode = "darken";
const rect: MediaChild = vector.rect({ x: 10, y: 20, width: 30, height: 40, fill: "#38bdf8", blendMode: blend });
const group: MediaNode = vector.group({ transform: { x: 100, y: 50, scale: 2 }, blendMode: "exclusion" }, rect);
const bounds = measureVectorBounds(group);
if (!bounds || bounds.x !== 120 || bounds.y !== 90 || bounds.width !== 60 || bounds.height !== 80) {
  throw new Error("Unexpected measureVectorBounds: " + JSON.stringify(bounds));
}

const resolveHook: ResolveFn = () => ({ duration: 2.2 });
const mix: AudioMixOptions = { ducking: true, duckingLevel: 0.25 };
void resolveHook;
void mix;

// 2. Fireside-style JSON-IR media with decimal duration (2.2s @ 25fps -> 55 frames, not 56) + onReport
const storyFilm = video({
  size: { width: 1080, height: 1080 },
  fps: 25,
  duration: "2.2s",
  render(ctx) {
    const d = ctx.director({ enter: "25%", hold: "75%" });
    const hero = d.cast("lead", { enter: "rise", easing: "easeOutUi" });
    const waves = stagger.wave(3, 0.5, { eachMs: 40, windowSeconds: 1 });
    ctx.report("shot", "intro");
    ctx.report("frames", ctx.timeline.totalFrames);
    ctx.report("eased", Math.round(easeOutUi(0.5) * 1000) / 1000);
    ctx.report("wave0", waves[0] ?? 0);
    const codeChip: MediaChild = Code({ code: "const n = 1;", blendMode: "multiply" });
    return Frame(
      { width: ctx.width, height: ctx.height },
      Fill({ color: "#0f172a" }),
      Vector({ width: ctx.width, height: ctx.height, viewBox: { x: 0, y: 0, width: 1080, height: 1080 } }, group),
      Stack(
        { direction: "column", motion: hero, entity: "hero-stack", sourceRef: "canary.ts:10" },
        Text(
          { color: "#f8fafc", size: 48, entity: "hero-title", semantic: { origin: { file: "canary.ts", line: 12 } } },
          "Canary",
        ),
        codeChip,
      ),
    );
  },
});

const reported: Array<[string, unknown]> = [];
const html = renderToHtml({
  media: storyFilm,
  seconds: 0,
  composite: false,
  onReport: (key, value) => reported.push([key, value]),
});
if (!html.includes("Canary") || !html.includes('data-si-entity="hero-title"') || !html.includes("data-si-origin=")) {
  throw new Error("Rendered HTML missing expected text or entity/origin annotations");
}
const framesEntry = reported.find(([k]) => k === "frames");
if (!framesEntry || framesEntry[1] !== 55) {
  throw new Error("Expected decimal-tolerant totalFrames=55, got: " + JSON.stringify(reported));
}

// 3. Podium-style Program (sequence + time)
const opener = image({
  size: { width: 1280, height: 720 },
  render: () => Frame({ width: 1280, height: 720 }, Fill({ color: "#111827" }), Text({ color: "#fff", size: 40 }, "Slide 1")),
});
const deckProgram = sequence([{ id: "opening", content: opener, hold: "1s" }]);
const timedDeck = time(deckProgram, { size: { width: 1280, height: 720 }, fps: 30 });
const deckHtml = renderStillHtml(timedDeck, { frame: 0, composite: false });
if (!deckHtml.includes("Slide 1")) {
  throw new Error("Timed Program render missing Slide 1");
}

// 4. Phase 1 APIs: protocol, takes, outline, capabilities, review/craft, transitions, vite
if (SUPERIMG_PROTOCOL_VERSION !== 1 || !SUPERIMG_HARNESS_OPERATIONS.OUTLINE) {
  throw new Error("Unexpected protocol constants");
}
const caps = describeCapabilities();
if (!caps.hitTest || !caps.reducedMotion) {
  throw new Error("Unexpected capabilities manifest: " + JSON.stringify(caps));
}
const outline: readonly OutlinePart[] = extractOutlineParts(deckProgram, { width: 1280, height: 720, fps: 30 });
if (outline.length !== 1 || outline[0]?.id !== "opening") {
  throw new Error("Unexpected extractOutlineParts: " + JSON.stringify(outline));
}
const motionReport = inspectMotion(storyFilm);
if (!motionReport.phases || motionReport.phases.length !== 2) {
  throw new Error("Unexpected inspectMotion phases");
}
const sheet = renderContactSheet(storyFilm, { times: [0, 1.1], columns: 2, tileSize: 240 });
if (sheet.sampleCount !== 2 || !sheet.html.includes("Canary")) {
  throw new Error("Unexpected renderContactSheet output");
}
const craft = checkCraft(storyFilm, { times: [0, 1.1] });
if (typeof craft.ok !== "boolean" || craft.temporal.sampleCount !== 2) {
  throw new Error("Unexpected checkCraft report");
}
const takeStore = createMemoryTakeStore();
if (!Array.isArray(await takeStore.list())) {
  throw new Error("Unexpected takes memory store");
}
if (programTransitions.blurCrossfade().preset !== "blurCrossfade") {
  throw new Error("Unexpected programTransitions preset");
}
const vitePlugins = superimgHostVite();
if (!Array.isArray(vitePlugins) || vitePlugins.length < 4) {
  throw new Error("Unexpected superimgHostVite plugins");
}

// 5. Phase 1.5 checks: trajectories, causal diff, unified verify(), 2D spatial layout, Boundary-aligned protocol envelope & SpatialPin
const traj = inspectTrajectories(storyFilm, { times: [0, 1.1] });
const trajDiff = diffTrajectories(traj, traj);
if (trajDiff.status !== "unchanged-at-samples") {
  throw new Error("Unexpected change in sampled trajectories");
}
expectMedia(trajDiff).toHavePreservedPosition("hero-title");
const badgePlan = (x: number) => planOutputs(video({
  size: { width: 64, height: 32 }, duration: "2f", fps: 30,
  render: () => Frame({ width: 64, height: 32 },
    Frame({ id: "badge", x, y: 2, width: 10, height: 10, fill: "#ff0000" })),
}));
const change = changedRanges(badgePlan(2),badgePlan(10)).renditions[0];
if (change.observed !== 2 || change.ranges[0]?.until !== 2 || change.gaps.length) throw new Error("Range discovery failed");
if (retime(10,{at:1,hold:2,rejoin:8}).picture(2)!==1 || typeof replayPositions!=="function" || typeof positionAt!=="function") throw new Error("Program workflow exports failed");
const edit = checkEdit(badgePlan(2), badgePlan(10), {
  frames: "all", target: { id: "badge" },
  expect: op => ({ ...op, bounds: { ...op.bounds, x: op.bounds.x + 8 } }),
});
assertEdit(edit);
if (edit.observed !== 2) throw new Error("Expected exact badge edit");
const plan = planOutputs(storyFilm, { format: "png", at: "1s" });
if (!renderToHtml({target: plan.targets[0]}).includes("Canary") || verify(plan).results.length !== 1) {
  throw new Error("Output plan failed");
}
const verified = verify(storyFilm, { times: [0, 1.1], contactSheet: { columns: 2, tileSize: 200 } });
if (!verified.contactSheet || verified.temporal.sampleCount !== 2) {
  throw new Error("Unexpected verify() report");
}
const layout = resolveSpatialLayout(
  [{ id: "bubble", width: 200, height: 80, anchor: { x: 400, y: 400, width: 60, height: 60 } }],
  { bounds: { x: 0, y: 0, width: 1080, height: 1080 } },
);
if (!layout.allClear || !layout.byId["bubble"]) {
  throw new Error("Unexpected resolveSpatialLayout result");
}
const pin: SpatialPin = {
  id: "pin-1",
  createdAt: new Date().toISOString(),
  atSeconds: 1.1,
  normX: 0.5,
  normY: 0.5,
  entity: "hero",
  note: "Tighten margin",
};
const env: SuperImgProtocolEnvelope<SpatialPin> = {
  ok: true,
  requestId: "req-1",
  delivery: "committed",
  value: pin,
};
if (!env.ok || env.value.id !== "pin-1") {
  throw new Error("Unexpected protocol envelope");
}
const interactiveDemo = defineInteractive<{ n: number }>({
  size: { width: 640, height: 360 },
  sample: { n: 1 },
  guide: { id: "demo", steps: [{ id: "s1", label: "S1", duration: "1s", scene: {} }] },
  render: (ctx) => Frame({ width: ctx.width, height: ctx.height }, Text({ id: "val" }, String(ctx.data.n))),
});
const recordedVideo = recordPath(interactiveDemo, [{ atSeconds: 0, data: { n: 7 } }], { durationSeconds: 1 });
if (recordedVideo.media !== "video") {
  throw new Error("Unexpected recordPath media output");
}
// Typed VideoDefinition<TData> (like recordPath output) must pass directly to verify() without casts
const recordedVerified = verify(recordedVideo, { times: [0, 0.5] });
if (!recordedVerified.ok) {
  throw new Error("Unexpected recordedVideo verify failure: " + JSON.stringify(recordedVerified.findings));
}

// 6. Batch A + B checks: typed inputs + codegen, pure stateMachine, vector trim/feather/morphPath, binary DisplayList codec
const rigInputs = defineInputs({
  mood: input.enum(["calm", "excited"], "calm"),
  glow: input.number(3, { min: 0, max: 12 }),
  puff: input.trigger({ label: "Puff" }),
});
const typed = image({ inputs: rigInputs, render: ctx => Text({}, ctx.data.mood) });
if (false) {
  // @ts-expect-error the enum is inferred from rigInputs
  verify(typed, { data: { mood: "unknown" } });
  // @ts-expect-error a still patch must also honor the controls
  renderStillHtml(typed, { data: { glow: "wrong" } });
}
const swiftBindings = generateInputBindings(rigInputs, { lang: "swift", name: "RigInputs" });
const kotlinBindings = generateInputBindings(rigInputs, { lang: "kotlin", name: "RigInputs" });
if (!swiftBindings.includes("struct RigInputs") || !kotlinBindings.includes("data class RigInputs")) {
  throw new Error("Unexpected generated input bindings");
}
const characterRig = defineStateMachine({
  initial: "idle",
  states: {
    idle: { scale: 1, color: "#f97316" },
    puffed: { scale: 1.25, color: "#ef4444" },
  },
  transitions: [
    { from: "idle", to: "puffed", trigger: "puff", duration: 0.4, easing: "spring" },
    { from: "puffed", to: "idle", trigger: "relax", duration: 0.3, easing: "easeOutCubic" },
  ],
});
const smSample = evaluateStateMachine(characterRig, [{ atSeconds: 0, trigger: "puff" }], 0.2);
if (smSample.state !== "puffed" || smSample.values.scale <= 1) {
  throw new Error("Unexpected stateMachine evaluation: " + JSON.stringify(smSample));
}
const morphed = morphPath("M 0 0 L 100 0 L 100 100 Z", "M 10 10 Q 50 0 90 90", 0.5);
if (!morphed.startsWith("M") || !morphed.includes("C")) {
  throw new Error("Unexpected morphPath output: " + morphed);
}
const trimPathHtml = renderStillHtml(
  image({
    size: { width: 200, height: 100 },
    inputs: rigInputs,
    render: (ctx) =>
      Frame(
        { width: ctx.width, height: ctx.height },
        Vector(
          { viewBox: { x: 0, y: 0, width: 200, height: 100 } },
          vector.path({
            d: morphed,
            stroke: "#38bdf8",
            strokeWidth: 4,
            trimStart: 0.1,
            trimEnd: 0.8,
            feather: Number(ctx.data.glow ?? 3),
          }),
        ),
      ),
  }),
  { frame: 0, composite: false },
);
if (!trimPathHtml.includes('pathLength="1"') || !trimPathHtml.includes("feGaussianBlur")) {
  throw new Error("Rendered vector missing trim or feather lowering");
}
const encodedDl = encodeDisplayListBinary({
  kind: "@foxworth/superimg/display-list",
  schemaVersion: 1,
  width: 200,
  height: 100,
  ops: [
    {
      id: "p1",
      kind: "path",
      bounds: { x: 0, y: 0, width: 200, height: 100 },
      opacity: 1,
      d: "M 0 0 L 100 100",
      trimStart: 0.1,
      trimEnd: 0.9,
      feather: 2.5,
      entity: "ribbon",
    },
  ],
  anchors: [],
  issues: [],
});
const decodedDl = decodeDisplayListBinary(encodedDl);
if (validateDisplayListFrame(decodedDl).length || !displayListToSvg(decodedDl).includes("<path")) {
  throw new Error("DisplayList projection failed");
}
if (decodedDl.ops.length !== 1 || decodedDl.ops[0]?.feather !== 2.5) {
  throw new Error("Unexpected binary DisplayList round-trip");
}

console.log("✓ Downstream canary passed (strict .d.ts compile + Phase 0, 1, 1.5 & Batch A/B public APIs)");
`,
    "utf8",
  );

  // Strict typecheck AND emit JS from the isolated consumer directory
  execFileSync(
    tscBin,
    [
      "--strict",
      "--target",
      "ES2022",
      "--module",
      "NodeNext",
      "--moduleResolution",
      "NodeNext",
      "--outDir",
      join(workDir, "out"),
      consumerTs,
    ],
    { cwd: workDir, stdio: "inherit" },
  );

  // Execute the compiled consumer against the packed tarball
  execFileSync(process.execPath, [join(workDir, "out", "consumer.js")], {
    cwd: workDir,
    stdio: "inherit",
  });
  // Exercise the actual package conditions from a client with React installed.
  function linkPeer(name, from = superimgNodeModules) {
    const dest = join(workDir, "node_modules", name);
    if (existsSync(dest)) return;
    mkdirSync(dirname(dest), { recursive: true });
    symlinkSync(join(from, name), dest);
  }
  for (const peer of ["@types/react", "react", "react-dom"]) linkPeer(peer);
  const serverTs = join(workDir, "server.ts");
  writeFileSync(serverTs, `import { captureHtmlArtifact } from "@foxworth/superimg/browser-export";
import { Player } from "@foxworth/superimg/react";
import { MediaPlayerIsland } from "@foxworth/superimg/next";
if (false) {
  // @ts-expect-error no client capture in Server Components
  captureHtmlArtifact("<p/>", { width: 100, height: 100 });
  // @ts-expect-error client Player cannot receive props here
  Player({} as never);
  // @ts-expect-error the Next client island cannot receive props here
  MediaPlayerIsland({} as never);
}
for (const stub of [captureHtmlArtifact, Player, MediaPlayerIsland]) {
  let threw = false;
  try { stub(); } catch (err) { threw = /client/i.test(String(err)); }
  if (!threw) throw new Error("Expected client-only server stub");
}`);
  const opts = { cwd: workDir, stdio: "inherit" };
  execFileSync(tscBin, ["--strict", "--target", "ES2022", "--module", "NodeNext",
    "--customConditions", "react-server", "--outDir", "out", serverTs], opts);
  execFileSync(process.execPath, ["--conditions=react-server", "out/server.js"], opts);

  const nodeDir = join(repoRoot, "packages", "superimg-node-public", "node_modules");
  const nodeTarget = join(workDir, "node_modules", "@foxworth", "superimg-node");
  mkdirSync(nodeTarget, { recursive: true });
  execFileSync("tar", ["-xzf", join(distReleaseDir, "foxworth-superimg-node-" + packedPkg.version + ".tgz"),
    "-C", nodeTarget, "--strip-components=1"]);
  const nodePkg = JSON.parse(readFileSync(join(nodeTarget, "package.json"), "utf8"));
  for (const name of [...Object.keys(nodePkg.dependencies), "@foxworth/boundary", "@foxworth/sigil"]) linkPeer(name, nodeDir);
  linkPeer("@types/node", join(repoRoot, "node_modules"));
  const hostTs = join(workDir, "host.ts");
  writeFileSync(hostTs, `import { defineMediaLib } from "@foxworth/superimg-node/plugins";
import { VariantReuseCache, captureSeekableHtmlDiagnostics, prepareSource, type PreparedPreview, type LoadedNodeMediaValue } from "@foxworth/superimg-node/source";
import { openMovie, type MovieReceipt, type MovieReviewClock } from "@foxworth/superimg-node/review";
const cache = new VariantReuseCache<string>();
cache.set({source:"v1",renderer:"host"}, "ok");
if (cache.size !== 1 || typeof captureSeekableHtmlDiagnostics !== "function") throw new Error("Missing host utilities");
async function readDelivery(receipt: MovieReceipt, trustedSource: LoadedNodeMediaValue) {
  const movie = await openMovie(receipt);
  try {
    const clock: MovieReviewClock = movie.clock;
    const sample = await movie.window({ from: 0, until: clock.totalFrames });
    const hit = await movie.locate({ frame: 0, x: 0, y: 0 }, trustedSource);
    return [sample.frames[0].png, hit.status === "candidate" && hit.match.site?.file];
  } finally {
    await movie.dispose();
  }
}
if (typeof openMovie !== "function") throw Error("Movie review unavailable");
const lib = defineMediaLib({ id: "demo", version: "1", extensions: ["demo"] });
if (lib.extensions[0] !== ".demo") throw Error("Media library registration failed");
if (false) {
  const source: PreparedPreview = await prepareSource(".", "scene", { kind: "singular", preview: true });
  await source.dependencies.verify();
  source.resources.forBrowser();
}`);
  execFileSync(tscBin, ["--strict", "--target", "ES2022", "--module", "NodeNext",
    "--outDir", "out", hostTs], opts);
  execFileSync(process.execPath, ["out/host.js"], opts);
  console.log("✓ Packed React Server Components and Node plugin host passed");
} finally {
  rmSync(workDir, { recursive: true, force: true });
}
