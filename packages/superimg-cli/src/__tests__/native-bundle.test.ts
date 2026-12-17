import { fileURLToPath } from "node:url";
import { bundleMediaProgram } from "@superimg/core/bundler";
import { expect, it } from "vitest";
import { parseTemplate } from "../cli/utils/template-config.js";
import { renderFromBundle } from "../render-from-bundle.js";

it("paints typed text in a deployed bundle with native font bytes", async () => {
  const file = fileURLToPath(new URL("../../../../examples/basics/hello-world/hello-world.media.ts", import.meta.url));
  const entry = { bundle: await bundleMediaProgram(file), parsed: await parseTemplate(file) };
  const bytes = await renderFromBundle(entry, { encoding: { format: "png" }, endFrame: 1 });
  expect(Buffer.from(bytes).subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
}, 30_000);
