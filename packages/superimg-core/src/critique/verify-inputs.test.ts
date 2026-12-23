import { expect, it } from "vitest";
import { defineInputs, input, video } from "@superimg/types";
import { Frame, Text } from "@superimg/stdlib/tree";
import { verify } from "../runtime/outputs.js";
import { diffTrajectories, inspectTrajectories } from "./craft-review.js";

const cover = video({
  duration: 2, fps: 30,
  inputs: defineInputs({
    tone: input.enum(["night", "paper"] as const, "paper"),
    copies: input.number(1, { min: 1, max: 5 }),
  }),
  sample: { tags: ["old"] },
  render: ({ data }) => Frame({ width: 420, height: 180 },
    Text({ entity: "cover" }, [data.tone, data.copies, ...data.tags].join(" "))),
});

it("uses the inferred patch for both trajectories and an explicitly configured sheet", () => {
  const result = verify(cover, {
    data: { tone: "night", tags: ["new"] }, times: [0],
    contactSheet: { count: 1, data: { copies: 3 } },
  });
  expect(result.trajectories[0]?.samples[0]?.text).toBe("night 1 new");
  expect(result.contactSheet?.html).toContain("night 3 new");
  expect(cover.sample?.tags).toEqual(["old"]);
});

it("rejects invalid untyped controls before sampling", () => {
  const invalid = JSON.parse('{"tone":"purple"}');
  expect(() => verify(cover, { data: invalid })).toThrow(/tone/);
  expect(() => verify(cover, { contactSheet: { data: invalid } })).toThrow(/tone/);
  expect(() => verify(cover, { loop: { data: invalid } })).toThrow(/tone/);
  expect(() => inspectTrajectories(cover, { data: invalid })).toThrow(/tone/);
  expect(() => diffTrajectories(cover, cover, { after: { data: { copies: 6 } } })).toThrow(/copies/);
});

if (false) {
  // @ts-expect-error unknown enum value
  verify(cover, { data: { tone: "purple" } });
  // @ts-expect-error misspelled input
  verify(cover, { data: { copis: 2 } });
  // @ts-expect-error extra application data is also inferred
  verify(cover, { data: { tags: [0] } });
  // @ts-expect-error nested overrides share the same input schema
  verify(cover, { contactSheet: { data: { tone: "purple" } } });
  // @ts-expect-error inspection uses the same patch
  inspectTrajectories(cover, { data: { copies: "no" } });
  // @ts-expect-error the shared patch is also checked
  diffTrajectories(cover, cover, { data: { tone: "purple" } });
}

it("compares actual render output across passes", () => {
  let n = 0;
  const ambient = video({
    duration: 1,
    render: () => Text({}, String(++n)),
  });
  expect(verify(ambient, { times: [0] }).determinism).toBeUndefined();
  expect(verify(ambient, { times: [0], determinism: true }).determinism).toEqual({
    evidence: "rendered-html-replay",
    findings: [expect.stringMatching(/frame 0/)],
  });
});

it("measures per-frame intent and isolates an abrupt excursion",()=>{
 const media=video({size:{width:320,height:180},fps:10,duration:"6f",render:ctx=>Frame({width:320,height:180},
   Frame({entity:"van",x:ctx.timeline.frame===2?160:0,width:20,height:20}),
   Frame({entity:"pin",x:60,width:20,height:20}))});
 const result=verify(media,{motionChecks:true,expect:{van:{visibleBy:0,settledBy:.1,near:{entity:"pin",within:40}}}});
 expect(result.temporal.sampleCount).toBe(6);
 expect(result.findings.map(f=>f.code)).toEqual(expect.arrayContaining(["MOTION_GLITCH","INTENT_SETTLED","INTENT_NEAR"]));
 expect(verify(media,{expect:{van:{settledBy:.3,near:{entity:"pin",within:61}}}}).findings.filter(f=>f.code.startsWith("INTENT"))).toEqual([]);
});

it("reports an exhausted budget rather than passing an empty sample",()=>{
 const report=verify(cover,{budgetMs:0});
 expect(report.coverage).toEqual({planned:60,observed:0,budgetExceeded:true});
 expect(report.ok).toBe(false);
});
