import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { computeMediaRoute, discoverMediaSources, selectMediaSources } from "./project.js";
import { compileNodeMediaSource } from "./source.js";

const roots: string[] = [];
function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  roots.push(dir);
  return dir;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("File-based routing, unified config, MediaLib bundlerPlugins, and _layout.ts", () => {
  it("discovers collections, strips (route-groups), ignores _private and configured room/ dirs, and dedupes bundles", () => {
    const root = tempDir("superimg-routing-");
    for (const dir of [
      "src/_shared/cast",
      "src/episodes/(season-1)/ep01",
      "src/episodes/(season-1)/ep01/room",
      "src/shorts/one-pinch",
      "src/shorts/board-holds",
      "output/shorts/one-pinch",
    ]) {
      mkdirSync(join(root, dir), { recursive: true });
    }
    writeFileSync(join(root, "src/_shared/cast/helper.media.ts"), "export default {};");
    writeFileSync(join(root, "src/episodes/_layout.ts"), "export default {};");
    writeFileSync(join(root, "src/episodes/(season-1)/ep01/index.media.ts"), "export default {};");
    writeFileSync(join(root, "src/episodes/(season-1)/ep01/index.es.media.ts"), "export default {};");
    writeFileSync(join(root, "src/episodes/(season-1)/ep01/room/draft.media.ts"), "export default {};");
    writeFileSync(join(root, "src/shorts/one-pinch/one-pinch.media.ts"), "export default {};");
    writeFileSync(join(root, "src/shorts/board-holds/index.media.ts"), "export default {};");
    writeFileSync(join(root, "output/shorts/one-pinch/stale.media.ts"), "export default {};");

    const discovered = discoverMediaSources(root, {
      mediaDir: "src",
      ignore: ["**/room/**"],
    });
    expect(discovered.map((d) => ({ routeId: d.route.routeId, collection: d.route.collection, groups: d.route.groups, slug: d.route.slug, fileVariant: d.route.fileVariant }))).toEqual([
      { routeId: "episodes/ep01", collection: "episodes", groups: ["season-1"], slug: "ep01", fileVariant: undefined },
      { routeId: "episodes/ep01", collection: "episodes", groups: ["season-1"], slug: "ep01", fileVariant: "es" },
      { routeId: "shorts/board-holds", collection: "shorts", groups: [], slug: "board-holds", fileVariant: undefined },
      { routeId: "shorts/one-pinch", collection: "shorts", groups: [], slug: "one-pinch", fileVariant: undefined },
    ]);

    expect(selectMediaSources(root, "shorts", { mediaDir: "src", ignore: ["**/room/**"] }).map((s) => s.route.routeId)).toEqual([
      "shorts/board-holds",
      "shorts/one-pinch",
    ]);
    expect(computeMediaRoute("src/episodes/(season-1)/ep01/index.media.ts", "src")).toMatchObject({
      routeId: "episodes/ep01",
      collection: "episodes",
      groups: ["season-1"],
      slug: "ep01",
    });
  });

  it("supports defineEntry() factory and automatic compose() in _layout.ts with cascading _config.ts and ?raw", async () => {
    const root = tempDir("superimg-layout-");
    mkdirSync(join(root, "src/shorts/one-pinch"), { recursive: true });
    mkdirSync(join(root, "src/cards/hero"), { recursive: true });

    writeFileSync(
      join(root, "superimg.config.mjs"),
      `export default {
        mediaDir: "src",
        defaults: { fps: 30, size: { width: 1080, height: 1920 }, safeArea: { left: 60, top: 288, right: 192, bottom: 672 } },
        libs: [{
          kind: "superimg.media-lib",
          id: "test-story",
          version: "1.0.0",
          extensions: [".story"],
          packs: [],
          hasPlugin: false,
          bundlerPlugins: [{
            name: "test-story-loader",
            load(id) {
              if (!id.endsWith(".story")) return null;
              return 'export default { title: "ONE PINCH FROM LIB" };';
            },
          }],
          toPluginRegistration: () => null,
          toBundlerPlugins: () => [{
            name: "test-story-loader",
            load(id) {
              if (!id.endsWith(".story")) return null;
              return 'export default { title: "ONE PINCH FROM LIB" };';
            },
          }],
          toCraftCritic: () => undefined,
        }],
      };`,
    );

    writeFileSync(
      join(root, "src/shorts/_config.ts"),
      `export default { background: "#23263d", destinations: ["1080x1920"] };`,
    );

    writeFileSync(
      join(root, "src/shorts/_layout.ts"),
      `import { defineLayout, image, Frame, Text } from "@foxworth/superimg";
const layout = defineLayout({
  create(entry, ctx) {
    return image({
      size: { width: ctx.config.width ?? 1080, height: ctx.config.height ?? 1920 },
      background: ctx.config.background ?? "#000000",
      render: () => Frame(
        { width: "fill", height: "fill", fill: ctx.config.background ?? "#000000" },
        Text({ color: "#ffffff" }, \`\${ctx.route.collection}:\${ctx.route.slug}:\${entry.title}:\${entry.rawNote.trim()}\`),
      ),
    });
  },
});
export const defineEntry = layout.defineEntry;
export default layout;`,
    );

    writeFileSync(join(root, "src/shorts/one-pinch/note.md"), "SALT_CARD");
    writeFileSync(join(root, "src/shorts/one-pinch/script.story"), "ignored");
    writeFileSync(
      join(root, "src/shorts/one-pinch/index.media.ts"),
      `import { defineEntry } from "../_layout";
import story from "./script.story";
import rawNote from "./note.md?raw";
export default defineEntry({ title: story.title, rawNote });`,
    );

    // Automatic ancestor compose() layout test
    writeFileSync(
      join(root, "src/cards/_layout.ts"),
      `import { defineLayout } from "@foxworth/superimg";
export default defineLayout({
  defaults: { background: "#112233" },
  compose(media, ctx) {
    return {
      ...media,
      config: { ...media.config, background: ctx.config.background ?? "#112233" },
    };
  },
});`,
    );
    writeFileSync(
      join(root, "src/cards/hero/index.media.ts"),
      `import { image, Frame, Text } from "@foxworth/superimg";
export default image({
  size: { width: 640, height: 360 },
  render: () => Frame({ width: "fill", height: "fill", fill: "#112233" }, Text({ color: "#ffffff" }, "HERO")),
});`,
    );

    const shortCompiled = await compileNodeMediaSource(root, "shorts/one-pinch");
    expect(shortCompiled.compiled.media).toBeDefined();
    expect(shortCompiled.compiled.media!.config?.width).toBe(1080);
    expect(shortCompiled.compiled.media!.config?.height).toBe(1920);
    expect(shortCompiled.compiled.media!.config?.background).toBe("#23263d");
    const rendered = shortCompiled.compiled.media!.render({
      width: 1080,
      height: 1920,
      data: {},
      std: {} as never,
      asset: () => "",
    } as never);
    expect(JSON.stringify(rendered)).toContain("shorts:one-pinch:ONE PINCH FROM LIB:SALT_CARD");

    const cardCompiled = await compileNodeMediaSource(root, "cards/hero");
    expect(cardCompiled.compiled.media?.config?.background).toBe("#112233");
  });
});
