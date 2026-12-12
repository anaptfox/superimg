import { expect, it } from "vitest";
import { video } from "@superimg/types";
import { Frame, Text } from "@superimg/stdlib/tree";
import { planOutputs, verify } from "./outputs.js";

const media = video({
  size: { width: 320, height: 180 }, duration: "2s", fps: 24,
  sample: { tone: "plain" },
  variants: { paper: { tone: "paper" }, night: { tone: "night" } },
  editions: { short: { size: { width: 180, height: 320 } } },
  render: ctx => Frame({ width: ctx.width, height: ctx.height }, Text({ entity: "label" }, ctx.data.tone)),
});

it("uses one planned edition and variant matrix for preview and verification", () => {
  const plan = planOutputs(media, { editions: ["root", "short"], variants: ["paper", "night"] });
  expect([...plan].map(t => [t.editionId, t.data.tone, t.size.width])).toEqual([
    ["default", "night", 320], ["short", "night", 180],
    ["default", "paper", 320], ["short", "paper", 180],
  ]);
  const report = verify(plan, { times: [0] });
  expect(report.results.map(r => r.report.trajectories[0]?.samples[0]?.text)).toEqual(["night","night","paper","paper"]);
});
it("preflights ambiguous or unsupported selections", () => {
  expect(() => planOutputs(media)).toThrow(/variants/);
  expect(() => planOutputs(media, { editions: ["missing"], variants: ["paper"] })).toThrow(/edition/);
  expect(() => planOutputs(media, { for: ["1080x1080.mp4"], variants: ["night"] })).toThrow(/Square/);
});
it("keeps the still selection in preview and verification", () => {
  const plan = planOutputs(media, { format: "png", at: "24f", variants: ["night"] });
  expect(plan.targets[0]?.seconds).toBe(1);
  expect(verify(plan).results[0]?.report.trajectories[0]?.samples.map(s => s.seconds)).toEqual([1]);
});
