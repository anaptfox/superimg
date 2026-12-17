import { describe, expect, it } from "vitest";
import { applyTemplateResolve } from "../packages/superimg-core/src/index";
import { renderTemplateFrame } from "../packages/superimg-core/src/rendering/render-frame";
import { createPreparedStdlibForTemplate } from "../packages/superimg-core/src/shared/stdlib-capabilities";
import { scanTreeLayoutIssues } from "../packages/superimg-core/src/validation/tree";
import { checkNativePortability, lowerDisplayList, walkMediaTree } from "../packages/superimg-stdlib/src/tree/index";
import documentary from "./composed/documentary-reel/documentary-reel.media";
import thread from "./social/thread/thread.media";

async function prepare(media: typeof documentary | typeof thread, data: Record<string, unknown> = {}) {
  const resolved = await applyTemplateResolve(media as Parameters<typeof applyTemplateResolve>[0], { data });
  const { template } = resolved;
  const preparedStdlib = await createPreparedStdlibForTemplate(template);
  return { template, data: resolved.data, preparedStdlib };
}

async function sample(media: typeof documentary | typeof thread, data: Record<string, unknown> = {}) {
  const prepared = await prepare(media, data);
  return (progress: number) => {
    const { tree, ctx } = renderTemplateFrame({
      ...prepared, progress, composite: false,
    });
    expect(checkNativePortability(tree!, { inlineCss: prepared.template.config?.inlineCss ?? [] }).reasons).toEqual([]);
    const { ops } = lowerDisplayList(tree!, { width: ctx.width, height: ctx.height, strict: true });
    const copy = ops.flatMap(op => op.kind === "text" ? op.lines.map(line => line.text) : []);
    return { ops, copy };
  };
}

describe("native documentary and post thread", () => {
  it("retains all five cuts and reproduces the runner and caption on a reverse seek", async () => {
    const at = await sample(documentary);
    const plate = at(0.32);
    expect(plate.copy).toContain("The Zoetrope");
    expect(plate.ops.filter(op => op.kind === "ellipse" && op.bounds.width < 40)).toHaveLength(12);
    expect(at(0.08).copy).toContain("Motion is a lie");
    expect(at(0.5).copy).toContain("Animal Locomotion");
    expect(at(0.78).copy).toContain("Sixteen a Second");
    expect(at(0.98).copy).toContain("superimg.dev");
    expect(at(0.32)).toEqual(plate);
  });

  it("keeps the thread author and handle separate while the progress rail fills", async () => {
    const prepared = await prepare(thread);
    for (const frame of [0, 24, 60, 654]) {
      const { tree, ctx } = renderTemplateFrame({ ...prepared, frame, composite: false });
      const nodes = walkMediaTree(tree!, { width: ctx.width, height: ctx.height });
      const issues = scanTreeLayoutIssues(nodes, { frame, progress: ctx.timeline.progress });
      expect(issues.filter(issue => ["FLOW_TEXT_LINE_OVERLAP", "ZERO_BOX"].includes(issue.code))).toEqual([]);
    }
  });

  it.each(["slide", "stack", "flip"])("retains media, metrics and the end card for %s transitions", async transition => {
    const at = await sample(thread, {
      transition, position: "counter",
      tweets: [{ text: "Post #one", stats: { likes: 42 }, media: [{ kind: "video", src: "clip.mp4", poster: "still.png" }] }, "Two"],
    });
    const first = at(0.25);
    expect(first.copy).toContain("1 / 2");
    expect(first.copy).toContain("42");
    expect(first.ops.some(op => op.kind === "image" && op.asset === "still.png")).toBe(true);
    expect(at(0.6).copy).toContain("Two");
    expect(at(0.9).copy).toContain("posts in this thread by @mayabuilds");
    expect(at(0.25)).toEqual(first);
  });
});
