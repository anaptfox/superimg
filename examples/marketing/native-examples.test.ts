import { describe, expect, it } from "vitest";
import type { RuntimeTemplate } from "../../packages/superimg-core/src/rendering/runtime-info";
import { renderTemplateFrame } from "../../packages/superimg-core/src/rendering/render-frame";
import { createPreparedStdlibForTemplate } from "../../packages/superimg-core/src/shared/stdlib-capabilities";
import { checkNativePortability, lowerDisplayList } from "../../packages/superimg-stdlib/src/tree/index";
import launch from "./feature-launch/feature-launch.media";
import testimonial from "./testimonial-split/testimonial-split.media";
import comparison from "./before-after-ui/before-after-ui.media";
import galaxy from "./code-galaxy/code-galaxy.media";

describe("portable marketing scenes", () => {
  it("projects all four galaxy arms into twelve stable batches on reverse seeks", async () => {
    const preparedStdlib = await createPreparedStdlibForTemplate(galaxy);
    const paths = (progress: number) => {
      const { tree } = renderTemplateFrame({ template: galaxy, data: {}, progress, composite: false, preparedStdlib });
      expect(checkNativePortability(tree!).portable).toBe(true);
      const frame = lowerDisplayList(tree!, { width: 1920, height: 1080, strict: true });
      return frame.ops.flatMap(op => op.kind === "path" ? [op.d] : []);
    };
    const early = paths(0.2);
    expect(early).toHaveLength(12);
    expect(early.join("").match(/M/g)).toHaveLength(14000);
    expect(paths(0.8)).not.toEqual(early);
    expect(paths(0.2)).toEqual(early);
  });

  it.each(["wipe", "split"] as const)("retains typed form labels during %s", async (transition) => {
    const template = comparison as unknown as RuntimeTemplate;
    const preparedStdlib = await createPreparedStdlibForTemplate(template);
    const data = { ...comparison.sample, transition };
    const { tree } = renderTemplateFrame({ template, data, progress: 0.48, composite: false, preparedStdlib });
    expect(checkNativePortability(tree!).portable).toBe(true);
    const frame = lowerDisplayList(tree!, { width: 1920, height: 1080, strict: true });
    const labels = frame.ops.flatMap(op => op.kind === "text" ? op.lines.map(line => line.text) : []);
    expect(labels).toEqual(expect.arrayContaining(["Submit Form", "Create account"]));
    const action = frame.ops.find(op => op.kind === "text" && op.lines[0]?.text === "Create account");
    expect(action?.clips?.some(clip => clip.width > 500 && clip.width < 600)).toBe(transition === "wipe");
  });

  it.each([[1920, 1080], [1080, 1080], [1080, 1920]])("paints the launch and quote at %i×%i", async (width, height) => {
    for (const scene of [launch, testimonial]) {
      const template = scene as unknown as RuntimeTemplate;
      const preparedStdlib = await createPreparedStdlibForTemplate(template);
      const paint = (progress: number) => {
        const { tree } = renderTemplateFrame({
          template, width, height, data: scene.sample ?? {}, progress, composite: false, preparedStdlib,
        });
        const { background, ...config } = template.config ?? {};
        expect(checkNativePortability(tree!, { ...config, background: typeof background === "string" ? background : undefined }).reasons).toEqual([]);
        return lowerDisplayList(tree!, { width, height, strict: true }).ops;
      };
      if (scene === launch) {
        const labels = (p: number) => paint(p).flatMap(op => op.kind === "text" ? op.lines.map(l => l.text) : []).join(" ");
        expect(labels(0.28)).toContain("Scout");
        expect(labels(0.47)).toContain("Planner");
        expect(labels(0.69)).toContain("THROUGHPUT");
        expect(labels(0.92)).toContain("Download for Mac");
      } else {
        const first = paint(0.5);
        expect(first.some(op => op.kind === "text" && op.lines[0]?.text === "REVIEW")).toBe(true);
        expect(first.some(op => op.id?.startsWith("underline-") && op.bounds.width > 0)).toBe(true);
        expect(paint(0.91).some(op => op.id?.startsWith("underline-"))).toBe(false);
        expect(paint(0.5)).toEqual(first);
      }
    }
  });
});
