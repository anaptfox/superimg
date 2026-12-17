import { expect, it } from "vitest";
import { applyTemplateResolve } from "../../packages/superimg-core/src/index";
import { renderTemplateFrame } from "../../packages/superimg-core/src/rendering/render-frame";
import { createPreparedStdlibForTemplate } from "../../packages/superimg-core/src/shared/stdlib-capabilities";
import { checkNativePortability, lowerDisplayList } from "../../packages/superimg-stdlib/src/tree/index";
import faq from "./faq/faq.media";
import list from "./list/list.media";
import changelog from "./changelog/changelog.media";

async function frame(media: typeof faq | typeof list | typeof changelog, data: Record<string, unknown>) {
  const resolved = await applyTemplateResolve(media as Parameters<typeof applyTemplateResolve>[0], { data });
  const { template } = resolved;
  const preparedStdlib = await createPreparedStdlibForTemplate(template);
  const { tree } = renderTemplateFrame({ template, data: resolved.data, progress: 0.8, composite: false, preparedStdlib });
  expect(checkNativePortability(tree!).reasons).toEqual([]);
  const { width = 1920, height = 1080 } = template.config ?? {};
  return lowerDisplayList(tree!, { width, height, strict: true }).ops;
}

it("strikes each measured myth line and retains the answer", async () => {
  const myth = (question: string) => frame(faq, { items: [{ question, answer: "False." }] });
  const short = await myth("Is it true?");
  const long = await myth("This deliberately long question should need more than one line in the measured myth box.");
  expect(short.map(op => op.id)).toContain("strike-0");
  expect(short.map(op => op.id)).not.toContain("strike-1");
  expect(long.map(op => op.id)).toContain("strike-1");
  expect(long.some(op => op.kind === "text" && op.lines[0]?.text === "False.")).toBe(true);
});

it.each(["square", "circle", "plain"])("draws the %s rank and progress spine", async numberStyle => {
  const ops = await frame(list, { numberStyle, direction: "up", theme: "dark" });
  expect(ops.map(op => op.id)).toContain("spine-fill");
});

it("draws the rule and release heading on dark paper", async () => {
  const ops = await frame(changelog, { version: "1.2.3", theme: "dark" });
  expect(ops.map(op => op.id)).toContain("rule");
  expect(ops.some(op => op.kind === "text" && op.lines.some(line => line.text.includes("1.2.3")))).toBe(true);
});
