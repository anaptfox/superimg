import { copyFileSync, existsSync, readFileSync, mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { SuperImgProjectConfig } from "../config/index.js";
import { defineMediaLib } from "../plugins/media-lib.js";
import { centralTakesRoot, listTakes, readTake, recordTakeFeedback } from "../takes/index.js";
import { exportNodeBatch, exportNodeMedia } from "./export.js";
import { discoverMediaSources } from "./project.js";
import { captureQaStrip } from "./qa-strip-capture.js";
import { checkNodeSource } from "./source-check.js";

const roots: string[] = [];
function tempProject(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "superimg-lib-first-")));
  roots.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("SuperImg lib-first API (zero superimg.config.ts, custom stateDir)", () => {
  it("checks timeline audio from the original file and samples resolved timing on the selected clock", async () => {
    const root = tempProject();
    const audioFile = join(root, "loop.wav");
    copyFileSync(new URL("../../../../examples/showcase/cleft/assets/loop.wav", import.meta.url), audioFile);
    writeFileSync(join(root, "scene.media.ts"), `
      import { video, Frame, Fill } from "@foxworth/superimg";
      export default video({
        size: { width: 64, height: 32 }, duration: "1s", fps: 10,
        audio: { clips: [{ id: "loop", src: new URL("./loop.wav", import.meta.url).href }] },
        resolve: async () => ({ cues: [{ id: "hold", start: "2f", end: "8f", still: "6f" }] }),
        render: () => Frame({ width: 64, height: 32 }, Fill({ color: "#123456" })),
      });
    `);
    const check = await checkNodeSource({ projectRoot: root, source: "scene", includeAudioLoudness: true });
    expect(check.audioLoudness?.file).toBe(audioFile);
    expect(check.audioLoudness?.metrics.integratedLufs).toEqual(expect.any(Number));
    const strip = await captureQaStrip("scene", {
      projectRoot: root, sample: "cues", coldReadFrame: 3, writeFile: false,
    });
    expect(strip.frames).toEqual([0, 6]);
    expect(strip.beats[1]?.label).toBe("hold");
    expect(strip.coldRead?.frame).toBe(3);
  }, 30000);

  it("runs discovery, checkNodeSource, exportNodeMedia/Batch, takes, and captureQaStrip purely via in-memory projectConfig", async () => {
    const root = tempProject();
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "fireside-consumer", version: "1.0.0" }));
    mkdirSync(join(root, "films/shorts/one-pinch/room"), { recursive: true });
    mkdirSync(join(root, "films/shorts/board-holds"), { recursive: true });

    // No superimg.config.ts anywhere on disk!
    const customLib = defineMediaLib({
      id: "mock-fireside",
      version: "1.0.0",
      extensions: [".script.md"],
      bundlerPlugins: [
        {
          name: "mock-fireside-script",
          load(id) {
            if (!id.endsWith(".script.md")) return null;
            return `export default { title: "SALT POT", cues: [{ id: "shot-1", kind: "shot", start: 0, end: 1, still: 0 }] };`;
          },
        },
      ],
    });

    const inMemoryConfig: SuperImgProjectConfig = {
      mediaDir: "films",
      outDir: "renders",
      stateDir: ".fireside",
      ignore: ["**/room/**"],
      libs: [customLib],
      defaults: {
        fps: 30,
        size: { width: 360, height: 640 },
        destinations: ["360x640.svg"],
        safeArea: { left: 20, top: 60, right: 20, bottom: 100 },
      },
    };

    writeFileSync(join(root, "films/shorts/one-pinch/room/notes.media.ts"), "export default {};");
    writeFileSync(join(root, "films/shorts/one-pinch/one-pinch.script.md"), "# Script");
    writeFileSync(
      join(root, "films/shorts/one-pinch/index.media.ts"),
      `import { svg, Vector, vector } from "@foxworth/superimg";
import script from "./one-pinch.script.md";
export default svg({
  size: { width: 360, height: 640 },
  resolve: () => ({ cues: script.cues }),
  render: () => Vector(
    { width: 360, height: 640, viewBox: { x: 0, y: 0, width: 360, height: 640 } },
    vector.rect({ x: 0, y: 0, width: 360, height: 640, fill: "#101420" }),
    vector.circle({ cx: 180, cy: 320, r: 100, fill: "#f8fafc" }),
  ),
});`,
    );
    writeFileSync(
      join(root, "films/shorts/board-holds/index.media.ts"),
      `import { svg, Vector, vector } from "@foxworth/superimg";
export default svg({
  size: { width: 360, height: 640 },
  render: () => Vector(
    { width: 360, height: 640, viewBox: { x: 0, y: 0, width: 360, height: 640 } },
    vector.rect({ x: 0, y: 0, width: 360, height: 640, fill: "#202438" }),
    vector.rect({ x: 60, y: 260, width: 240, height: 120, fill: "#fbbf24" }),
  ),
});`,
    );

    // 1. Discovery honors in-memory mediaDir & ignore without superimg.config.ts
    const discovered = discoverMediaSources(root, { projectConfig: inMemoryConfig });
    expect(discovered.map((d) => d.route.routeId)).toEqual(["shorts/board-holds", "shorts/one-pinch"]);

    // 2. Programmatic checkNodeSource with in-memory projectConfig + coldRead
    const check = await checkNodeSource({
      projectRoot: root,
      source: "shorts/one-pinch",
      projectConfig: inMemoryConfig,
      coldRead: true,
    });
    expect(check.ok).toBe(true);
    expect(check.coldRead).toBeDefined();
    expect(check.coldRead!.findings).toEqual([]);

    // 3. Programmatic QA strip capture (SVG lane, zero Chromium needed!)
    const strip = await captureQaStrip("shorts/one-pinch", {
      projectRoot: root,
      projectConfig: inMemoryConfig,
      primaryWidth: 360,
      thumbWidth: 180,
    });
    expect(strip.pngBuffer.byteLength).toBeGreaterThan(500);
    expect(strip.pngPath).toContain(join(".fireside", "inspect", "shorts", "one-pinch"));
    expect(existsSync(strip.pngPath!)).toBe(true);
    expect(strip.coldReadFindings).toEqual([]);

    // 4. Programmatic single export with custom outDir, cut label, and custom stateDir takes
    const exported = await exportNodeMedia({
      projectRoot: root,
      source: "shorts/one-pinch",
      projectConfig: inMemoryConfig,
      label: "cut 1",
    });
    expect(exported.file).toBe(join(root, "renders", "shorts", "one-pinch", "cuts", "cut-1.svg"));
    expect(existsSync(exported.file!)).toBe(true);
    expect(exported.take?.label).toBe("cut 1");
    expect(exported.take?.directory).toContain(centralTakesRoot(root, ".fireside"));

    // 5. Programmatic takes store read & feedback against custom stateDir
    const filmDir = join(root, "films", "shorts", "one-pinch");
    const listed = listTakes(filmDir, ".fireside");
    expect(listed).toHaveLength(1);
    const updated = recordTakeFeedback({
      mediaDir: filmDir,
      id: listed[0]!.id,
      good: ["clean silhouette at 180px"],
      stateDir: ".fireside",
    });
    expect(readTake(filmDir, "cut 1", ".fireside").good).toEqual(["clean silhouette at 180px"]);
    expect(updated.id).toBe(listed[0]!.id);

    // 6. Programmatic batch export across collection `shorts`
    const batch = await exportNodeBatch({
      projectRoot: root,
      selector: "shorts",
      projectConfig: inMemoryConfig,
    });
    expect(batch.count).toBe(2);
    expect(batch.exports.map((e) => e.route.routeId)).toEqual(["shorts/board-holds", "shorts/one-pinch"]);
    expect(existsSync(join(root, "renders", "shorts", "board-holds", "board-holds.svg"))).toBe(true);
    expect(existsSync(join(root, "renders", "shorts", "one-pinch", "one-pinch.svg"))).toBe(true);

    const primary = batch.exports.find(result => result.route.slug === "board-holds")!;
    const primaryManifest = readFileSync(primary.manifestPath, "utf8");
    const variantSource = join(root, "films/shorts/board-holds/index.es.media.ts");
    writeFileSync(variantSource, readFileSync(join(root, "films/shorts/board-holds/index.media.ts")));
    const variant = await exportNodeMedia({ projectRoot: root, source: variantSource, projectConfig: inMemoryConfig });
    expect(variant.file).toBe(join(root, "renders/shorts/board-holds/board-holds.es.svg"));
    const cuts = await exportNodeBatch({
      projectRoot: root, selector: "shorts/board-holds", projectConfig: inMemoryConfig, label: "cut 1", concurrency: 2,
    });
    expect(cuts.count).toBe(2);
    const files = [primary, variant, ...cuts.exports];
    expect(new Set(files.map(result => result.file)).size).toBe(4);
    expect(new Set(files.map(result => result.manifestPath)).size).toBe(4);
    for (const result of files) {
      expect(JSON.parse(readFileSync(result.manifestPath, "utf8")).renditions[0].path).toBe(result.file);
    }
    expect(readFileSync(primary.manifestPath, "utf8")).toBe(primaryManifest);

    // Ensure zero `.superimg` directory was created anywhere when stateDir=".fireside"
    expect(existsSync(join(root, ".superimg"))).toBe(false);
  });
});
