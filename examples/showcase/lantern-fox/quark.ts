//! Direct SuperImg → Quark desktop launcher for Lantern Fox (no SuperWindow, no Electron).
//!
//! Run with:
//!   pnpm exec tsx examples/showcase/lantern-fox/quark.ts
//!   pnpm exec tsx examples/showcase/lantern-fox/quark.ts --bench

import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { createInteractiveSurface } from "../../../packages/superimg-node-public/dist/surface.js";
import { lanternFoxInteractive } from "./lantern-fox.interactive.js";
import { LANTERN_FOX_COMPACT_MOODS } from "./rig.js";

const WIDTH = 420;
const HEIGHT = 336;

interface QuarkSurfaceHandle {
  readonly closed: boolean;
  metrics(): { width: number; height: number; scale: number; generation: number };
  present(rgba: Uint8Array, generation: number): void;
  show(): void;
  close(): void;
  setAppearance(appearance: { cornerRadius?: number }): void;
  setCursor?(cursor: string): void;
}

interface QuarkDesktopHandle {
  readonly closed: boolean;
  displays(): Array<{
    primary: boolean;
    scale: number;
    name?: string;
    frame: { x: number; y: number; width: number; height: number };
    workArea: { x: number; y: number; width: number; height: number };
  }>;
  pointer?(): { x: number; y: number } | null;
  surface(opts: Record<string, unknown>): QuarkSurfaceHandle;
  pump(ms: number): void;
  events(): Array<{ type: string; key?: string; x?: number; y?: number }>;
  close(): void;
}

async function loadQuarkStandalone(): Promise<() => QuarkDesktopHandle> {
  const envPath = process.env.QUARK_ELECTRON_PATH;
  const siblingPath = resolve(
    dirname(fileURLToPath(import.meta.url)),
    "../../../../quark/plugins/electron/index.mjs",
  );
  const candidates = [envPath, "@quark/electron", existsSync(siblingPath) ? siblingPath : undefined].filter(
    (p): p is string => Boolean(p),
  );
  for (const spec of candidates) {
    try {
      const mod = (await import(spec)) as { standalone?: () => QuarkDesktopHandle };
      if (typeof mod.standalone === "function") return mod.standalone;
    } catch {
      // Try next candidate
    }
  }
  throw new Error(
    'Could not load "@quark/electron". Install it or set QUARK_ELECTRON_PATH to quark/plugins/electron/index.mjs.',
  );
}

async function main() {
  if (process.argv.includes("--bench")) {
    const si = await createInteractiveSurface(lanternFoxInteractive, {
      width: WIDTH,
      height: HEIGHT,
      dpr: 2,
      fps: 30,
    });
    await si.renderFrameAsync(0.1);
    const mainMs: number[] = [];
    const totalMs: number[] = [];
    for (let i = 1; i <= 20; i++) {
      const t0 = performance.now();
      const pending = si.renderFrameAsync(i * 0.033);
      mainMs.push(Number((performance.now() - t0).toFixed(2)));
      await pending;
      totalMs.push(Number((performance.now() - t0).toFixed(2)));
    }
    const avg = (xs: number[]) => Number((xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(2));
    console.log(
      JSON.stringify(
        {
          backend: si.backendName,
          physical: `${si.physicalWidth}x${si.physicalHeight}`,
          mainThreadMs: { avg: avg(mainMs), max: Math.max(...mainMs) },
          endToEndMs: { avg: avg(totalMs), max: Math.max(...totalMs) },
        },
        null,
        2,
      ),
    );
    si.dispose();
    return;
  }

  const standalone = await loadQuarkStandalone();
  const desktop = standalone();
  const displays = desktop.displays();
  const ptr = typeof desktop.pointer === "function" ? desktop.pointer() : null;
  const activeDisplay =
    (ptr
      ? displays.find(
          (d) =>
            ptr.x >= d.frame.x &&
            ptr.x < d.frame.x + d.frame.width &&
            ptr.y >= d.frame.y &&
            ptr.y < d.frame.y + d.frame.height,
        )
      : undefined) ??
    displays.find((d) => d.scale >= 2) ??
    displays.find((d) => d.primary) ??
    displays[0];

  const area = activeDisplay?.workArea ?? { x: 0, y: 25, width: 1440, height: 875 };
  const winX = Math.round(area.x + (area.width - WIDTH) / 2);
  const winY = Math.round(area.y + Math.min(180, Math.max(40, (area.height - HEIGHT) / 3)));

  const surface = desktop.surface({
    at: [winX, winY],
    size: [WIDTH, HEIGHT],
    input: "bounds",
    stacking: "above-applications",
    spaces: ["all", "full-screen-auxiliary"],
    chrome: true,
    label: "Lantern Fox",
  });
  surface.setAppearance({ cornerRadius: 20 });

  let metrics = surface.metrics();
  let si = await createInteractiveSurface(lanternFoxInteractive, {
    width: metrics.width,
    height: metrics.height,
    dpr: metrics.scale,
    fps: 30,
  });

  const startMs = Date.now();
  let closed = false;
  let rebuilding = false;
  let hoveredId: string | null = null;
  let pointerInside = false;

  function shutdown() {
    if (closed) return;
    closed = true;
    clearInterval(pumpTimer);
    clearInterval(renderTimer);
    try { si.dispose(); } catch {}
    try { if (!surface.closed) surface.close(); } catch {}
    try { if (!desktop.closed) desktop.close(); } catch {}
    process.exit(0);
  }

  function updateHover(x: number, y: number, t: number) {
    const hits = si.hitTest(x, y);
    const interactiveHit = hits.find((h) => h.id?.startsWith("btn-") || h.id === "fox-hit");
    const nextHover = interactiveHit?.id ?? null;
    if (nextHover !== hoveredId) {
      hoveredId = nextHover;
      si.setData({ hoveredId, pointerInside }, t);
      try { surface.setCursor?.(nextHover ? "pointing-hand" : "arrow"); } catch {}
    }
  }

  const first = await si.renderFrameAsync(0);
  surface.present(first.rgba, metrics.generation);
  surface.show();
  desktop.pump(16);
  console.log(
    `[lantern-fox] live in Quark on "${activeDisplay?.name ?? "display"}" (${metrics.width}x${metrics.height} @${metrics.scale}x, backend=${si.backendName})`,
  );

  // Fast 8ms AppKit pump — never blocked by rasterization.
  const pumpTimer = setInterval(async () => {
    if (closed) return;
    try {
      desktop.pump(4);
      const t = (Date.now() - startMs) / 1000;
      for (const ev of desktop.events()) {
        if (ev.type === "dismissed" || (ev.type === "key-down" && ev.key === "escape")) {
          shutdown();
          return;
        }
        if (ev.type === "pointer-enter") {
          pointerInside = true;
          si.setData({ pointerInside }, t);
          if (typeof ev.x === "number" && typeof ev.y === "number") updateHover(ev.x, ev.y, t);
        } else if (ev.type === "pointer-exit") {
          pointerInside = false;
          hoveredId = null;
          si.setData({ pointerInside: false, hoveredId: null }, t);
        } else if (ev.type === "pointer-move") {
          if (typeof ev.x === "number" && typeof ev.y === "number") {
            pointerInside = true;
            updateHover(ev.x, ev.y, t);
          }
        } else if (ev.type === "pointer-up" && typeof ev.x === "number" && typeof ev.y === "number") {
          const hits = si.hitTest(ev.x, ev.y);
          const hit = hits.find((h) => h.id?.startsWith("btn-") || h.id === "fox-hit");
          if (hit?.id?.startsWith("btn-")) {
            const mood = LANTERN_FOX_COMPACT_MOODS.find((m) => m.id === hit.id!.slice(4));
            if (mood) si.dispatch(mood.trigger, { warmth: mood.warmth }, t);
          } else if (hit?.id === "fox-hit") {
            si.dispatch("poke", { warmth: 0.98 }, t);
          }
        } else if (ev.type === "metrics-changed" && !rebuilding) {
          const nextMetrics = surface.metrics();
          if (
            nextMetrics.scale !== metrics.scale ||
            nextMetrics.width !== metrics.width ||
            nextMetrics.height !== metrics.height
          ) {
            rebuilding = true;
            const prevTrace = si.exportTrace();
            si.dispose();
            metrics = nextMetrics;
            si = await createInteractiveSurface(lanternFoxInteractive, {
              width: metrics.width,
              height: metrics.height,
              dpr: metrics.scale,
              fps: 30,
            });
            for (const kf of prevTrace) {
              if (kf.trigger) si.dispatch(kf.trigger, kf.data, kf.atSeconds);
              else if (kf.data) si.setData(kf.data, kf.atSeconds);
            }
            rebuilding = false;
          } else {
            metrics = nextMetrics;
          }
        }
      }
    } catch (err) {
      console.error("[lantern-fox] pump error:", err);
      shutdown();
    }
  }, 8);

  const renderTimer = setInterval(() => {
    if (closed || rebuilding || si.rendering) return;
    const gen = metrics.generation;
    const t = (Date.now() - startMs) / 1000;
    void si
      .renderFrameAsync(t)
      .then((frame) => {
        if (closed || rebuilding || surface.closed) return;
        if (frame.changed && gen === metrics.generation) {
          try {
            surface.present(frame.rgba, gen);
          } catch (err: unknown) {
            if ((err as { code?: string })?.code !== "stale_metrics") throw err;
          }
        }
      })
      .catch((err) => {
        if (!closed) console.error("[lantern-fox] render error:", err);
      });
  }, 33);

  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
