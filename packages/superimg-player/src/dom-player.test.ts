/** @vitest-environment happy-dom */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { define, defineInputs, input, video } from "@superimg/types";
import { Frame, Text } from "@superimg/stdlib/tree";
import { createDomPlayer } from "./dom-player.js";
import { Player } from "./player.js";
import { createPartProjector } from "./program-projector.js";
import { choose, sequence, time } from "@superimg/core";
import { present } from "./program.js";

const template = define({
  config: { width: 320, height: 180, fps: 10, duration: 1 },
  render: (ctx) => Frame(
    { width: "fill", height: "fill" },
    Text({ size: 24 }, `frame:${ctx.globalFrame}`),
  ),
});

describe("createDomPlayer", () => {
  it.each(["dom", "player"] as const)("%s reports cues for the accepted clock", async (kind) => {
    const player = kind === "dom" ? createDomPlayer({ container: document.createElement("div") }) : new Player({ container: document.createElement("div") });
    const media = video({ size: { width: 320, height: 180 }, fps: 10, duration: "2s", sample: { fail: false },
      resolve: () => ({ cues: [{ id: "second", start: "10f", end: "20f" }, { id: "first", start: 0, end: "5f", still: "20f" }] }),
      render: ({ data }) => { if (data.fail) throw new Error("bad frame"); return Text("visible"); },
    });
    try {
      const loaded = await player.load(media);
      expect(loaded.status).toBe("success");
      if (loaded.status !== "success") throw new Error(loaded.message);
      expect(loaded.cues).toEqual([{ id: "first", startSeconds: 0, endSeconds: 0.5, stillSeconds: 1.9 }, { id: "second", startSeconds: 1, endSeconds: 2, stillSeconds: 1.5 }]);
      await expect(player.update({ fps: 20, data: { fail: true } })).rejects.toThrow("bad frame");
      expect(player.getCues()).toEqual(loaded.cues);
      await player.update({ fps: 20 });
      expect(player.getCues()).toEqual([{ id: "first", startSeconds: 0, endSeconds: 0.25, stillSeconds: 1 }, { id: "second", startSeconds: 0.5, endSeconds: 1, stillSeconds: 0.75 }]);
      const failed = await player.load(video({ duration: "1s", resolve: () => ({ cues: [{ id: "bad", start: 1, end: 0 }] }), render: () => Text("bad") }));
      expect(failed.status).toBe("error");
      expect(player.getCues()[0]?.endSeconds).toBe(0.25);
      const mixed = video({ duration: "2s", fps: 10, resolve: () => ({ cues: [{ id: "mixed", start: "10f", end: 1.5 }] }), render: () => Text("mixed") });
      expect((await player.load(mixed)).status).toBe("success");
      await expect(player.update({ fps: 5 })).rejects.toThrow("ends before it starts");
      expect(player.getState().fps).toBe(10);
      expect(player.getCues()[0]?.startSeconds).toBe(1);

    } finally { player.dispose(); }
  });

  it.each(["dom", "player"])("%s retains its next-load canvas after a failed size update", async (kind) => {
    const host = document.createElement("div");
    const player = kind === "dom" ? createDomPlayer({ container: host }) : new Player({ container: host });
    const media = video({ size: { width: 320, height: 180 }, duration: "1s", sample: { fail: false },
      render: (ctx) => {
        if (ctx.data.fail) throw new Error("candidate size failed");
        return Frame({ width: "fill", height: "fill" }, Text("visible"));
      },
    });
    await player.load(media);
    const accepted = player.getPresentation().accepted;
    await expect(player.update({ size: { width: 640, height: 360 }, data: { fail: true } })).rejects.toThrow("candidate size failed");
    expect(player.getPresentation().accepted).toEqual(accepted);
    expect(player.getState()).toMatchObject({ width: 320, height: 180 });
    await player.load(media);
    expect(player.getState()).toMatchObject({ width: 320, height: 180 });
    player.dispose();
  });

  it("exposes resolved cues, cueFindings, and breakdown on LoadResult and Player getters", async () => {
    const host = document.createElement("div");
    const player = new Player({ container: host });
    const media = video({
      size: { width: 320, height: 180 },
      duration: "2s",
      resolve: () => ({
        cues: [
          { id: "opener", start: 0, end: 2, still: 1 },
          { id: "line-1", start: 0.3, end: 1.5, still: 0.9 },
        ],
        cueFindings: [{ id: "line-1", code: "BUBBLE_TOO_LONG", message: "Too long." }],
        breakdown: { opener: { cast: ["mira"], props: ["lantern"] } },
      }),
      render: () => Frame({ width: "fill", height: "fill" }, Text("scene")),
    });
    const result = await player.load(media);
    expect(result.status).toBe("success");
    if (result.status === "success") {
      expect(result.cues).toEqual([
        { id: "opener", startSeconds: 0, endSeconds: 2, stillSeconds: 1 },
        { id: "line-1", startSeconds: 0.3, endSeconds: 1.5, stillSeconds: 0.9 },
      ]);
      expect(result.cueFindings).toEqual([{ id: "line-1", code: "BUBBLE_TOO_LONG", message: "Too long." }]);
      expect(result.breakdown).toEqual({ opener: { cast: ["mira"], props: ["lantern"] } });
    }
    expect(player.getCues()).toHaveLength(2);
    expect(player.getCueFindings()).toHaveLength(1);
    expect(player.getBreakdown()).toEqual({ opener: { cast: ["mira"], props: ["lantern"] } });
    player.dispose();
  });
  it("exposes opt-in bounded numeric diagnostics with mounted generation", async () => {
    const player = createDomPlayer({ container: document.createElement("div") });
    expect(player.getPerformance()).toBeNull();
    await player.load(template);
    expect(player.getPerformance()).toBeNull();
    await player.load(template, { performance: { capacity: 2 } });
    await player.seek({ frame: 1 });
    await player.update({ data: { privateValue: "never-recorded" } });
    const snapshot = player.getPerformance()!;
    expect(snapshot.generation).toBe(2);
    expect(snapshot.records).toHaveLength(2);
    expect(snapshot.counters.accepted).toBe(3);
    expect(snapshot.byKind.update.accepted).toBe(1);
    expect(JSON.stringify(snapshot)).not.toContain("never-recorded");
    player.dispose();
    expect(player.getPerformance()).toBeNull();
  });
  it("keeps facade presentation observers across session replacement and disposal", async () => {
    const accepted = vi.fn();
    const player = createDomPlayer({ container: document.createElement("div"), onFrameAccepted: accepted });
    const seen: number[] = [];
    player.on("presentation", (presentation) => seen.push(presentation.generation));
    expect(player.getPresentation()).toMatchObject({ generation: 0, accepted: null, disposed: false });
    await player.load(template);
    await player.seek({ frame: 4 });
    expect(player.getPresentation()).toMatchObject({ generation: 1, requestedFrame: 4, accepted: { frame: 4, revision: 2 } });
    const stale = player.seek({ frame: 4 });
    const latest = player.seek({ frame: 4 });
    expect(accepted).toHaveBeenCalledTimes(2);
    await expect(stale).rejects.toMatchObject({ code: "PLAYER_PRESENTATION_SUPERSEDED" });
    await latest;
    expect(accepted).toHaveBeenCalledTimes(3);
    await player.load(template);
    expect(player.getPresentation()).toMatchObject({ generation: 2, accepted: { frame: 0, revision: 1 } });
    player.dispose();
    expect(player.getPresentation()).toMatchObject({ generation: 3, accepted: null, disposed: true });
    expect(seen).toContain(3);
  });

  it.each(["manual", "timeline"] as const)("cancels an older %s candidate while the winning route prepares and fails", async (mode) => {
    const player = createDomPlayer({ container: document.createElement("div") });
    let release!: () => void;
    const slow = define({
      config: { width: 320, height: 180, fps: 10, duration: 1 },
      resolve: () => new Promise((resolve) => { release = () => resolve({ duration: "1s" }); }),
      render: () => Text("slow branch"),
    });
    const story = sequence([{ id: "branch", content: choose({ basic: template, slow, broken: template }) }]);
    const program = present(player, story, { mode, size: { width: 320, height: 180 }, fps: 10,
      routes: { branch: "basic" },
      prepare: (media, context) => {
        if (context.routes.branch === "broken") throw new Error("source preparation failed");
        return { media };
      },
    });
    try {
      await program.ready;
      const original = player.getPresentation();
      const first = program.choose("branch", "slow");
      await vi.waitFor(() => expect(release).toBeTypeOf("function"));
      expect(await program.choose("branch", "broken")).toMatchObject({ status: "error", message: "source preparation failed" });
      release();
      expect(await first).toMatchObject({ status: "error", details: { code: "PLAYER_LOAD_SUPERSEDED" } });
      expect(player.getPresentation()).toEqual(original);
      expect(program.snapshot().routes).toEqual({ branch: "basic" });
    } finally { program.dispose(); player.dispose(); }
  });

  it("loads the exact seven-frame retained clock and seeks to its last frame", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const media = time(sequence([{ id: "clip", content: video({
      size: { width: 320, height: 180 }, fps: 25, duration: "7f",
      render: (ctx) => Frame({ width: "fill", height: "fill" }, Text(`frame${ctx.timeline.frame}`)),
    }) }]), { size: { width: 320, height: 180 }, fps: 25 });
    const player = createDomPlayer({ container: host });
    try {
      expect((await player.load(media)).status).toBe("success");
      await player.seek({ frame: 999 });
      expect(player.getState()).toMatchObject({ totalFrames: 7, currentFrame: 6 });
    } finally { player.dispose(); }
  });
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("leaves the host-owned fallback in place while mounting a session", async () => {
    const host = document.createElement("div");
    const fallback = document.createElement("div");
    fallback.dataset.hostPoster = "1";
    host.appendChild(fallback);
    document.body.appendChild(host);

    const player = createDomPlayer({ container: host });
    expect(host.querySelector("[data-superimg-dom-stage]")).toBeNull();

    const result = await player.load(template);
    expect(result.status).toBe("success");
    expect(host.querySelector("[data-host-poster]")).toBe(fallback);
    expect(host.querySelectorAll("[data-superimg-dom-stage]")).toHaveLength(1);

    await player.seek({ frame: 9 });
    expect(player.getState().currentFrame).toBe(9);
    player.dispose();
    expect(host.querySelector("[data-host-poster]")).toBe(fallback);
    expect(host.querySelector("[data-superimg-dom-stage]")).toBeNull();
  });

  it("keeps the previous surface when a candidate frame fails", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const player = createDomPlayer({ container: host });
    expect((await player.load(template)).status).toBe("success");
    const iframe = host.querySelector("iframe");

    const invalid = define({
      config: { width: 320, height: 180, fps: 10, duration: 1 },
      render: () => { throw new Error("candidate failed"); },
    });
    expect((await player.load(invalid)).status).toBe("error");
    expect(host.querySelectorAll("iframe")).toHaveLength(1);
    expect(host.querySelector("iframe")).toBe(iframe);
    expect(player.getState().isReady).toBe(true);
    player.dispose();
  });

  it("atomically swaps to an already-ready replacement surface", async () => {
    const host = document.createElement("div");
    const fallback = document.createElement("div");
    fallback.dataset.hostPoster = "1";
    host.appendChild(fallback);
    document.body.appendChild(host);
    const player = createDomPlayer({ container: host });
    expect((await player.load(template)).status).toBe("success");
    const first = host.querySelector("iframe");

    const replacement = define({
      config: { width: 640, height: 360, fps: 12, duration: 2 },
      render: (ctx) => Frame(
        { width: "fill", height: "fill" },
        Text({ size: 32 }, `replacement:${ctx.globalFrame}`),
      ),
    });
    const result = await player.load(replacement);
    const second = host.querySelector("iframe");

    expect(result).toMatchObject({ status: "success", width: 640, height: 360, fps: 12 });
    expect(second).not.toBe(first);
    expect(host.querySelectorAll("iframe")).toHaveLength(1);
    expect(host.querySelector("[data-host-poster]")).toBe(fallback);
    expect(player.getState()).toMatchObject({ isReady: true, width: 640, height: 360 });
    player.dispose();
  });

  it("lets the latest overlapping load win without dropping the committed surface", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const accepted = vi.fn();
    const player = createDomPlayer({ container: host, onFrameAccepted: accepted });
    expect((await player.load(template)).status).toBe("success");
    const committed = host.querySelector("iframe");
    const first = define({
      config: { width: 400, height: 200, fps: 10, duration: 1 },
      render: (ctx) => Frame({ width: "fill", height: "fill" }, Text({}, `first:${ctx.globalFrame}`)),
    });
    const last = define({
      config: { width: 500, height: 250, fps: 10, duration: 1 },
      render: (ctx) => Frame({ width: "fill", height: "fill" }, Text({}, `last:${ctx.globalFrame}`)),
    });
    const stale = player.load(first);
    const latest = player.load(last);
    const [staleResult, latestResult] = await Promise.all([stale, latest]);

    expect(staleResult).toMatchObject({ status: "error", details: { code: "PLAYER_LOAD_SUPERSEDED" } });
    expect(accepted).toHaveBeenCalledTimes(2);
    expect(accepted.mock.lastCall?.[0].width).toBe(500);
    expect(latestResult).toMatchObject({ status: "success", width: 500 });
    expect(host.querySelectorAll("iframe")).toHaveLength(1);
    expect(host.querySelector("iframe")).not.toBe(committed);
    expect(player.getState().width).toBe(500);
    player.dispose();
  });

  it("keeps one stable runtime store while a Program projection switches still and video parts", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const player = createDomPlayer({ container: host });
    const store = player.store;
    const still = define({
      config: { width: 320, height: 180 },
      render: () => Frame({ width: "fill", height: "fill" }, Text({}, "still")),
    });
    const invalid = define({
      config: { width: 320, height: 180, fps: 10, duration: 1 },
      render: () => { throw new Error("bad Program part"); },
    });
    const projector = createPartProjector(player, [
      { id: "still", media: still },
      { id: "motion", media: template },
      { id: "broken", media: invalid },
    ]);
    expect((await projector.ready).status).toBe("success");
    expect(projector.currentId).toBe("still");
    expect(player.store).toBe(store);
    expect(player.getState().totalFrames).toBe(1);

    expect((await projector.next()).status).toBe("success");
    expect(projector.currentId).toBe("motion");
    expect(player.store).toBe(store);
    await player.seek({ seconds: 0.5 });
    expect(player.getState().currentFrame).toBe(5);

    const visibleMotion = host.querySelector("iframe");
    expect((await projector.go("broken")).status).toBe("error");
    expect(projector.currentId).toBe("motion");
    expect(host.querySelector("iframe")).toBe(visibleMotion);

    projector.dispose();
    player.dispose();
  });

  it("uses top-level retained IDs and projects a nested sequence as one page", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const player = createDomPlayer({ container: host });
    const chapter = sequence([
      { id: "setup", content: template },
      { id: "payoff", content: template },
    ]);
    const program = sequence([
      { id: "opener", content: template },
      { id: "chapter", content: chapter },
      { id: "closing", content: template },
    ]);
    const projector = createPartProjector(player, program, { size: { width: 320, height: 180 }, fps: 10 });

    expect(projector.parts.map((part) => part.id)).toEqual(["opener", "chapter", "closing"]);
    expect((await projector.ready).status).toBe("success");
    const chapterResult = await projector.go("chapter");
    expect(chapterResult).toMatchObject({ status: "success" });
    expect(projector.currentId).toBe("chapter");
    expect(player.getState().totalFrames).toBe(20);
    expect((await projector.next()).status).toBe("success");
    expect(projector.currentId).toBe("closing");
    projector.dispose();
    player.dispose();
  });

  it("passes a named leaf occurrence's data into its Program part", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const player = createDomPlayer({ container: host });
    const leaf = define<{ label: string }>({
      config: { width: 320, height: 180, fps: 10, duration: 1 },
      sample: { label: "sample" },
      render: (ctx) => Frame(
        { width: "fill", height: "fill" },
        Text({}, ctx.data.label),
      ),
    });
    const projector = createPartProjector(player, sequence([
      { id: "named-leaf", content: leaf, data: { label: "occurrence label" } },
    ]));
    let renderedHtml = "";
    player.on("rendered", (payload) => { renderedHtml = payload.html; });

    expect((await projector.ready).status).toBe("success");
    expect(renderedHtml).toContain("occurrence label");
    expect(projector.currentId).toBe("named-leaf");

    projector.dispose();
    player.dispose();
  });

  it("resolves a CSS selector", () => {
    const host = document.createElement("div");
    host.id = "sel";
    document.body.appendChild(host);
    const player = createDomPlayer({ container: "#sel" });
    expect(player.container).toBe(host);
    player.dispose();
  });

  it("supports mute/volume controls and safely handles audio-bearing templates without AudioContext", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const player = new Player({ container: host, muted: true, volume: 0.6 });
    expect(player.isMuted).toBe(true);
    expect(player.volume).toBe(0.6);

    const withAudio = define({
      config: {
        width: 320,
        height: 180,
        fps: 10,
        duration: 1,
        audio: {
          clips: [{ id: "bed", src: "https://cdn.example/bed.mp3", role: "music", at: "0s", duration: "1s" }],
        },
      },
      render: (ctx) => Frame({ width: "fill", height: "fill" }, Text({}, `frame:${ctx.globalFrame}`)),
    });

    const loaded = await player.load(withAudio);
    expect(loaded.status).toBe("success");
    player.setMuted(false);
    expect(player.isMuted).toBe(false);
    player.setVolume(0.25);
    expect(player.volume).toBe(0.25);
    player.play();
    player.pause();
    player.dispose();
  });

  it("detects prefers-reduced-motion, updates live while mounted, and forwards reducedMotion to render context", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);

    let matches = true;
    const listeners = new Set<(event: MediaQueryListEvent) => void>();
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === "(prefers-reduced-motion: reduce)" ? matches : false,
      media: query,
      onchange: null,
      addEventListener: (_type: string, cb: (event: MediaQueryListEvent) => void) => {
        listeners.add(cb);
      },
      removeEventListener: (_type: string, cb: (event: MediaQueryListEvent) => void) => {
        listeners.delete(cb);
      },
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => true,
    })) as unknown as typeof window.matchMedia;

    try {
      const rmMedia = define({
        config: { width: 320, height: 180, fps: 10, duration: 1 },
        render: (ctx) =>
          Frame({ width: "fill", height: "fill" }, Text({}, `rm:${String(ctx.reducedMotion)}`)),
      });

      const autoPlayer = createDomPlayer({ container: host });
      let latestHtml = "";
      autoPlayer.on("rendered", (payload) => {
        latestHtml = payload.html;
      });
      await autoPlayer.load(rmMedia);
      expect(latestHtml).toContain("rm:true");

      matches = false;
      for (const listener of listeners) {
        listener({ matches: false } as MediaQueryListEvent);
      }
      await vi.waitFor(() => {
        expect(latestHtml).toContain("rm:false");
      });

      autoPlayer.dispose();
      expect(listeners.size).toBe(0);

      matches = true;
      const forcedOff = createDomPlayer({ container: host, reducedMotion: false });
      let forcedOffHtml = "";
      forcedOff.on("rendered", (payload) => {
        forcedOffHtml = payload.html;
      });
      await forcedOff.load(rmMedia);
      expect(forcedOffHtml).toContain("rm:false");
      forcedOff.dispose();
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });

  it("supports typed inputs, live setInput/fireTrigger, and pointer onEntityClick/bindEntityTrigger", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const rigInputs = defineInputs({
      mood: input.enum(["calm", "excited"], "calm"),
      puff: input.trigger({ label: "Puff" }),
    });
    const media = define({
      config: { width: 200, height: 100, fps: 10, duration: 1 },
      inputs: rigInputs,
      render: (ctx) =>
        Frame(
          { width: 200, height: 100 },
          Text(
            { entity: "character", x: 0, y: 0, width: 200, height: 100 },
            `mood:${String(ctx.data.mood)}|puff:${String(ctx.data.puff ?? 0)}`,
          ),
        ),
    });

    const player = createDomPlayer({ container: host });
    let latestHtml = "";
    player.on("rendered", (payload) => {
      latestHtml = payload.html;
    });
    const loaded = await player.load(media);
    expect(loaded.status).toBe("success");
    expect(player.getInputSchema()?.mood?.kind).toBe("enum");
    expect(latestHtml).toContain("mood:calm|puff:0");

    await player.setInput("mood", "excited");
    expect(latestHtml).toContain("mood:excited|puff:0");

    const count = await player.fireTrigger("puff");
    expect(count).toBe(1);
    expect(latestHtml).toContain("mood:excited|puff:1");

    const boxRect = () => ({ left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100, x: 0, y: 0, toJSON: () => ({}) });
    host.getBoundingClientRect = boxRect;
    const stageEl = host.querySelector<HTMLElement>("[data-superimg-dom-stage]");
    if (stageEl) {
      stageEl.getBoundingClientRect = boxRect;
      const iframe = stageEl.querySelector("iframe") as HTMLIFrameElement | null;
      const doc = iframe?.contentDocument;
      const rootEl = doc?.getElementById("scale-wrapper") ?? doc?.getElementById("root") ?? doc?.body ?? stageEl;
      rootEl.getBoundingClientRect = boxRect;
      const entityEl = rootEl.querySelector<HTMLElement>('[data-si-entity="character"]');
      if (entityEl) entityEl.getBoundingClientRect = boxRect;
    }

    const clicked: string[] = [];
    const offClick = player.onEntityClick("character", (match) => {
      clicked.push(match.entity ?? "");
    });
    const offTrigger = player.bindEntityTrigger("character", "puff");

    host.dispatchEvent(new MouseEvent("click", { clientX: 100, clientY: 50, bubbles: true }));
    await vi.waitFor(() => {
      expect(latestHtml).toContain("mood:excited|puff:2");
    });
    expect(clicked).toEqual(["character"]);

    offClick();
    offTrigger();
    player.dispose();
  });
});

describe.each(["dom", "player"])("%s accepted frame", kind => {
  it("publishes only accepted facts, retains snapshots across failures and distinguishes new loads", async () => {
    const accepted = vi.fn();
    const opts = { container: document.createElement("div"), onFrameAccepted: accepted, suspended: true };
    const player = kind === "dom" ? createDomPlayer(opts) : new Player(opts);
    const lantern = video({
      size: { width: 64, height: 48 }, fps: 8, duration: "1s",
      sample: { fail: false, charge: 1 },
      render(ctx) {
        ctx.report("charge", ctx.data.charge);
        ctx.report("pose", ctx.timeline.frame);
        if (ctx.data.fail) throw new Error("rejected");
        return Text("lantern");
      },
    });
    try {
      expect(player.acceptedFrame).toBeNull();
      expect((await player.load(lantern)).status).toBe("success");
      expect(accepted).toHaveBeenCalledTimes(1);
      await player.seek({ frame: 3 });
      const first = player.acceptedFrame;
      expect(first).toMatchObject({ frame: 3, seconds: 3 / 8, width: 64, height: 48,
        generation: 1, inputRevision: 0, facts: { pose: 3, charge: 1 } });
      expect(Object.isFrozen(first?.facts)).toBe(true);
      expect(accepted.mock.calls.at(-1)?.[0]).toBe(first);
      const inputs = player.getInputs();
      await expect(player.update({ data: { fail: true } })).rejects.toThrow("rejected");
      expect(player.getInputs()).toEqual(inputs);
      expect(accepted).toHaveBeenCalledTimes(2);
      expect(player.acceptedFrame).toBe(first);
      await player.update({ data: { charge: 4 } });
      expect(player.acceptedFrame?.facts.charge).toBe(4);
      expect(first?.facts.charge).toBe(1);
      await player.load(lantern, { preserveTime: true });
      expect(accepted).toHaveBeenCalledTimes(4);
      expect(player.acceptedFrame).toMatchObject({ generation: 2, frame: 3 });
      player.play();
      expect(player.getState().isPlaying).toBe(false);
      await player.load(lantern, { preserveTime: true });
      expect(player.getState().isPlaying).toBe(false);
      player.setSuspended(false);
      expect(player.getState().isPlaying).toBe(true);
      player.setSuspended(true);
      expect(player.getState().isPlaying).toBe(false);
      player.pause();
      player.setSuspended(false);
      expect(player.getState().isPlaying).toBe(false);
    } finally { player.dispose(); }
    expect(player.acceptedFrame).toBeNull();
  });
});

describe("typed and host-provided player patches", () => {
  const media = video({
    inputs: defineInputs({
      mood: input.enum(["calm", "excited"], "calm"),
      speed: input.number(0, { min: 0, max: 10 }),
      ping: input.trigger(),
    }),
    sample: { cargo: ["seed"] },
    duration: 1,
    render: ({ data }) => Text(data.mood + ":" + data.cargo.join(",")),
  });

  if (false) {
    const container = document.createElement("div");
    const dom = createDomPlayer<typeof media>({ container });
    const player = new Player<typeof media>({ container });
    void dom.load(media, { data: { mood: "excited", cargo: ["kit"] } });
    // @ts-expect-error Load options infer data from the media argument, even on a generic host.
    void new Player({ container }).load(media, { data: { mood: "other" } });
    // @ts-expect-error A player update cannot invent fields.
    void player.update({ data: { speeed: 3 } });
    // @ts-expect-error Extra sample fields are typed too.
    void dom.setInputs({ cargo: [1] });
    // @ts-expect-error A named control retains its enum.
    void player.setInput("mood", "other");
  }

  it.each(["dom", "player"])("rejects invalid untyped data before %s can commit", async kind => {
    const accepted = vi.fn();
    const opts = { container: document.createElement("div"), onFrameAccepted: accepted };
    const player = kind === "dom" ? createDomPlayer(opts) : new Player(opts);
    const untyped: Record<string, unknown> = { mood: "unknown" };
    try {
      expect((await player.load(media, { data: untyped })).status).toBe("error");
      expect(accepted).not.toHaveBeenCalled();
      expect((await player.load(media)).status).toBe("success");
      await expect(player.setInputs(untyped)).rejects.toMatchObject({ code: "PLAYER_INVALID_INPUTS" });
      await expect(player.update({ data: { speed: 11 } })).rejects.toMatchObject({ code: "PLAYER_INVALID_INPUTS" });
      await expect(player.fireTrigger("speed")).rejects.toThrow("Unknown trigger");
      expect(accepted).toHaveBeenCalledTimes(1);
      await player.update({ data: { cargo: ["kit"], mood: "excited" } });
      expect(player.acceptedFrame?.html).toContain("excited:kit");
    } finally {
      player.dispose();
    }
  });
});
