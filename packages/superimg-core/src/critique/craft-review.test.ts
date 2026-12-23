import { describe, expect, it } from "vitest";
import { video } from "@superimg/types";
import { Fill, Frame, Stack, Text, Vector, vector } from "@superimg/stdlib/tree";
import { sequence } from "../composition/sequence.js";
import {
  checkCraft,
  diffTrajectories,
  inspectMotion,
  inspectTrajectories,
  renderContactSheet,
  verify,
} from "./craft-review.js";

describe("programmatic review & temporal craft checks", () => {
  it("inspectMotion extracts outline, director phases, and critique metrics", () => {
    const media = video({
      duration: "4s",
      fps: 30,
      render(ctx) {
        const d = ctx.director({ enter: "0.5s", hold: "3.0s", exit: "0.5s" });
        return Frame(
          { width: ctx.width, height: ctx.height },
          Fill({ color: "#0b1020" }),
          Stack(
            { width: "fill", height: "fill", align: "center", justify: "center" },
            Text({ motion: d.motion({ y: 20 }), color: "#ffffff" }, "Clear title"),
          ),
        );
      },
    });

    const report = inspectMotion(media);
    expect(report.outline).toHaveLength(3);
    expect(report.phases).toHaveLength(3);
    expect(report.metrics.duration).toBe(4);
    expect(report.metrics.holdSeconds).toBeCloseTo(3.0, 2);
  });

  it("renderContactSheet builds a deterministic HTML grid synchronously", () => {
    const media = video({
      duration: "2s",
      fps: 25,
      render(ctx) {
        return Frame(
          { width: ctx.width, height: ctx.height },
          Fill({ color: "#111827" }),
          Text({ color: "#ffffff" }, `t=${ctx.timeline.seconds.toFixed(1)}`),
        );
      },
    });

    const sheet = renderContactSheet(media, { times: [0, 1, 1.9], columns: 3, tileSize: 280 });
    expect(sheet.format).toBe("html");
    expect(sheet.sampleCount).toBe(3);
    expect(sheet.times).toEqual([0, 1, 1.9]);
    expect(sheet.html).toContain("<!DOCTYPE html>");
    expect(sheet.html).toContain("t=0.0");
    expect(sheet.html).toContain("t=1.0");
  });

  it("detects TEMPORAL_READING_TIME_SHORT on fast dense copy", () => {
    const fastCopy = video({
      duration: "1s",
      fps: 30,
      render(ctx) {
        return Frame(
          { width: ctx.width, height: ctx.height },
          Fill({ color: "#000" }),
          Text(
            { color: "#fff" },
            "This paragraph has way too many words to possibly read in one single second on screen.",
          ),
        );
      },
    });

    const report = checkCraft(fastCopy, { sampleCount: 4 });
    expect(report.findings.some((f) => f.code === "TEMPORAL_READING_TIME_SHORT")).toBe(true);
  });

  it("detects TEMPORAL_FOCAL_TELEPORT when primary subject jumps across the canvas", () => {
    const jumper = video({
      duration: "2s",
      fps: 30,
      render(ctx) {
        const atRight = ctx.timeline.seconds >= 1.0;
        return Frame(
          { width: 1000, height: 600 },
          Fill({ color: "#000" }),
          Vector(
            { width: 1000, height: 600 },
            vector.circle({
              cx: atRight ? 920 : 80,
              cy: atRight ? 520 : 80,
              r: 40,
              fill: "#38bdf8",
            }),
          ),
        );
      },
    });

    const report = checkCraft(jumper, { width: 1000, height: 600, times: [0.5, 1.1] });
    expect(report.findings.some((f) => f.code === "TEMPORAL_FOCAL_TELEPORT")).toBe(true);
    expect(report.temporal.maxFocalJump).toBeGreaterThan(0.45);
  });

  it("detects TEMPORAL_DEAD_AIR on blank stages and TEMPORAL_CLUTTER_SPIKE on overcrowded frames", () => {
    const emptyVideo = video({
      duration: "3s",
      fps: 30,
      render(ctx) {
        return Frame({ width: ctx.width, height: ctx.height }, Fill({ color: "#000" }));
      },
    });
    const deadReport = checkCraft(emptyVideo, { times: [0, 0.8, 1.6, 2.4] });
    expect(deadReport.findings.some((f) => f.code === "TEMPORAL_DEAD_AIR")).toBe(true);

    const cluttered = video({
      duration: "2s",
      fps: 30,
      render(ctx) {
        const shapes = Array.from({ length: 24 }, (_, i) =>
          vector.circle({ cx: 50 + (i % 6) * 100, cy: 50 + Math.floor(i / 6) * 100, r: 20, fill: "#f43f5e" }),
        );
        return Frame(
          { width: 800, height: 600 },
          Fill({ color: "#111" }),
          Vector({ width: 800, height: 600 }, ...shapes),
        );
      },
    });
    const clutterReport = checkCraft(cluttered, { width: 800, height: 600, times: [0, 1] });
    expect(clutterReport.findings.some((f) => f.code === "TEMPORAL_CLUTTER_SPIKE")).toBe(true);
  });

  it("supports Program inputs and pluggable domain critics", () => {
    const a = video({
      size: { width: 1280, height: 720 },
      duration: "1.5s",
      fps: 30,
      render: (ctx) => Frame({ width: ctx.width, height: ctx.height }, Fill({ color: "#111" }), Text({ color: "#fff" }, "Beat A")),
    });
    const b = video({
      size: { width: 1280, height: 720 },
      duration: "1.5s",
      fps: 30,
      render: (ctx) => Frame({ width: ctx.width, height: ctx.height }, Fill({ color: "#222" }), Text({ color: "#fff" }, "Beat B")),
    });
    const program = sequence([
      { id: "part-a", content: a },
      { id: "part-b", content: b },
    ]);

    const report = checkCraft(program, {
      width: 1280,
      height: 720,
      fps: 30,
      critics: [
        (ctx) => [
          {
            severity: "info",
            code: "CUSTOM_DOMAIN_CHECK",
            message: `Checked ${ctx.outline.length} outline parts across ${ctx.frames.length} frames`,
            suggestion: "No action needed",
          },
        ],
      ],
    });

    expect(report.outline.map((p) => p.id)).toEqual(["part-a", "part-b"]);
    expect(report.findings.some((f) => f.code === "CUSTOM_DOMAIN_CHECK" && f.source === "plugin")).toBe(true);
    expect(report.ok).toBe(true);
  });

  it("tracks entity trajectories, detects trajectory-based clip/overlap/velocity with origin attribution, and diffs causally", () => {
    const revA = video({
      size: { width: 1000, height: 600 },
      duration: "1s",
      fps: 30,
      render(ctx) {
        const fastX = ctx.timeline.seconds < 0.5 ? 60 : 880;
        return Frame(
          { width: 1000, height: 600 },
          Fill({ color: "#0f172a" }),
          Frame(
            {
              x: fastX,
              y: 100,
              width: 180,
              height: 60,
              entity: "hero-badge",
              sourceRef: "shots/open.md#L12",
              semantic: { origin: { file: "shots/open.md", line: 12, blockId: "open" } },
            },
            Text({ id: "hero-title", entity: "hero-title", color: "#ffffff" }, "Hello"),
          ),
          Frame(
            {
              x: 100,
              y: 420,
              width: 240,
              height: 60,
              entity: "caption",
              semantic: { origin: { file: "shots/open.md", line: 18 } },
            },
            Text({ id: "caption-text", entity: "caption-text", color: "#ffffff" }, "Sub"),
          ),
        );
      },
    });

    const revB = video({
      size: { width: 1000, height: 600 },
      duration: "1s",
      fps: 30,
      render(ctx) {
        const fastX = ctx.timeline.seconds < 0.5 ? 100 : 880;
        return Frame(
          { width: 1000, height: 600 },
          Fill({ color: "#0f172a" }),
          Frame(
            {
              x: fastX,
              y: 420,
              width: 240,
              height: 60,
              entity: "hero-badge",
              sourceRef: "shots/open.md#L12",
              semantic: { origin: { file: "shots/open.md", line: 12, blockId: "open" } },
            },
            Text({ id: "hero-title", entity: "hero-title", color: "#ffffff" }, "Hello v2"),
          ),
          Frame(
            {
              x: 100,
              y: 420,
              width: 240,
              height: 60,
              entity: "caption",
              semantic: { origin: { file: "shots/open.md", line: 18 } },
            },
            Text({ id: "caption-text", entity: "caption-text", color: "#ffffff" }, "Sub"),
          ),
        );
      },
    });

    const traj = inspectTrajectories(revA, { times: [0.4, 0.55] });
    const badgeTraj = traj.trajectories.find((t) => t.entity === "hero-badge");
    expect(badgeTraj).toBeDefined();
    expect(badgeTraj?.origin?.file).toBe("shots/open.md");
    expect(badgeTraj?.maxVelocityPxPerSec).toBeGreaterThan(3000);

    const craftB = checkCraft(revB, { times: [0.4, 0.55, 0.9] });
    const strobe = craftB.findings.find((f) => f.code === "TEMPORAL_STROBE_VELOCITY");
    expect(strobe?.entity).toBe("hero-badge");
    expect(strobe?.atSeconds).toBe(0.55);
    expect(strobe?.origin?.line).toBe(12);
    expect(craftB.findings.some((f) => f.code === "TEMPORAL_UNINTENDED_OVERLAP")).toBe(true);

    const diff = diffTrajectories(revA, revB, { times: [0.4, 0.55] });
    expect(diff.status).toBe("changed");
    expect(diff.changes.some((c) => c.kind === "moved" && c.entity === "hero-badge" && c.origin?.file === "shots/open.md")).toBe(true);
    expect(diff.changes.some((c) => c.kind === "text-changed" && c.entity === "hero-title" && c.afterText === "Hello v2")).toBe(true);
    expect(diff.changes.some((c) => c.kind === "new-overlap")).toBe(true);
  });

  it("verify() combines craft, trajectories, loop-seam, and contactSheet in one call", () => {
    const loopMedia = video({
      size: { width: 640, height: 360 },
      duration: "2s",
      fps: 20,
      temporal: "loop",
      render(ctx) {
        return Frame(
          { width: ctx.width, height: ctx.height },
          Fill({ color: "#111827" }),
          Text({ id: "loop-title", entity: "loop-title", color: "#ffffff" }, "Steady loop"),
        );
      },
    });

    const report = verify(loopMedia, {
      times: [0, 1, 1.9],
      contactSheet: { columns: 3, tileSize: 200 },
    });
    expect(report.ok).toBe(true);
    expect(report.trajectories.some((t) => t.entity === "loop-title")).toBe(true);
    expect(report.loop?.ok).toBe(true);
    expect(report.contactSheet?.sampleCount).toBe(6);
  });

  it("verifies audio clip overflow, voice overlap, missing ducking, and dead silence purely in verify()", () => {
    const audioVideo = video({
      size: { width: 1280, height: 720 },
      duration: "6s",
      fps: 30,
      audio: {
        mix: { ducking: false },
        clips: [
          { id: "vo-1", src: "voice-intro.mp3", role: "voice", at: "0s", duration: "2s" },
          { id: "vo-2", src: "voice-next.mp3", role: "voice", at: "1.2s", duration: "1.5s" },
          { id: "bgm", src: "music.mp3", role: "music", at: "0s", duration: "2.5s", volume: 0.7 },
          { id: "outro-sfx", src: "hit.mp3", role: "sfx", at: "5.5s", duration: "1.2s" },
        ],
      },
      render(ctx) {
        return Frame(
          { width: ctx.width, height: ctx.height },
          Fill({ color: "#0b1020" }),
          Text({ id: "title", color: "#ffffff" }, "Audio test"),
        );
      },
    });

    const report = verify(audioVideo, { times: [0, 3, 5.9] });
    expect(report.audio?.clipCount).toBe(4);
    expect(report.audio?.voiceOverlapCount).toBe(1);
    expect(report.audio?.duckingEnabled).toBe(false);
    expect(report.audio?.longestSilenceSeconds).toBeGreaterThanOrEqual(2.5);
    expect(report.findings.some((f) => f.code === "AUDIO_VOICE_OVERLAP" && f.entity === "vo-2")).toBe(true);
    expect(report.findings.some((f) => f.code === "AUDIO_MISSING_DUCKING" && f.entity === "bgm")).toBe(true);
    expect(report.findings.some((f) => f.code === "AUDIO_CLIP_OVERFLOW" && f.entity === "outro-sfx")).toBe(true);
    expect(report.findings.some((f) => f.code === "AUDIO_DEAD_SILENCE")).toBe(true);
  });

  it("collapses multi-primitive vector.group({ entity }) rigs into one logical focal element", () => {
    const rigVideo = video({
      duration: "2s",
      fps: 30,
      size: { width: 640, height: 360 },
      render(ctx) {
        const pixels = Array.from({ length: 30 }, (_, i) =>
          vector.path({
            d: `M${(i % 6) * 10} ${Math.floor(i / 6) * 10} h8 v8 h-8 z`,
            fill: "#f97316",
          }),
        );
        return Frame(
          { width: ctx.width, height: ctx.height },
          Fill({ color: "#0f172a" }),
          Vector(
            { width: ctx.width, height: ctx.height, viewBox: { x: 0, y: 0, width: 640, height: 360 } },
            vector.group({ entity: "actor:pig", transform: { x: 100, y: 80 } }, ...pixels),
          ),
        );
      },
    });
    const report = verify(rigVideo, { times: [0, 1, 1.9] });
    expect(report.temporal.maxVisibleLeafCount).toBe(1);
    expect(report.findings.some((f) => f.code === "TEMPORAL_CLUTTER_SPIKE")).toBe(false);
  });

  it("infers child canvas size and accepts explicit size option for Program inputs", () => {
    const slideA = video({
      duration: "1s",
      fps: 30,
      size: { width: 1280, height: 720 },
      render(ctx) {
        return Frame(
          { width: ctx.width, height: ctx.height },
          Fill({ color: "#0b1020" }),
          Text({ id: "slide-a", color: "#ffffff" }, "Slide A"),
        );
      },
    });
    const slideB = video({
      duration: "1s",
      fps: 30,
      size: { width: 1280, height: 720 },
      render(ctx) {
        return Frame(
          { width: ctx.width, height: ctx.height },
          Fill({ color: "#0b1020" }),
          Text({ id: "slide-b", color: "#ffffff" }, "Slide B"),
        );
      },
    });
    const deckProgram = sequence([
      { id: "a", content: slideA },
      { id: "b", content: slideB },
    ]);

    const autoReport = verify(deckProgram);
    expect(autoReport.outline.map((p) => p.id)).toEqual(["a", "b"]);
    const explicitReport = verify(deckProgram, { size: { width: 1280, height: 720 }, fps: 30, contactSheet: true });
    expect(explicitReport.contactSheet?.html).toContain("1280×720");
    expect(explicitReport.contactSheet?.html).toContain("Slide A");
    expect(explicitReport.contactSheet?.html).toContain("Slide B");
  });
});

it("tracks explicit fills, inherited fades and text below a stable child id", () => {
  const media = video({ size:{width:320,height:180},fps:10,duration:"1s",
    render:()=>Frame({width:320,height:180},
      Fill({entity:"sky",color:"blue"}),
      Frame({entity:"title",width:180,height:60,opacity:0},Text({id:"line",size:18},"Hello"))) });
  const {trajectories}=inspectTrajectories(media,{times:[0]});
  const sample=(key:string)=>trajectories.find(t=>t.entity===key)?.samples[0];
  expect(sample("sky")).toBeDefined();
  expect(sample("title")?.text).toBe("Hello");
  expect(sample("line")).toMatchObject({opacity:0,text:"Hello"});
});
