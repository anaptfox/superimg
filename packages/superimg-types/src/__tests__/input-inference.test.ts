import { describe, expect, it, expectTypeOf } from "vitest";
import { defineInputs, input, type InferInputs } from "../inputs.js";
import { define, image, ogImage, svg, video, type DataOf } from "../define.js";
import type { RenderOutput } from "../media-node.js";

const inputs = defineInputs({
  glow: input.number(3),
  mood: input.enum(["on-air", "off"], "off"),
  pulse: input.trigger(),
});
const render = () => ({} as RenderOutput);
const schemaOnly = video({
  inputs,
  duration: 2,
  variants: { live: { mood: "on-air" } },
  render({ data }) {
    expectTypeOf(data.glow).toEqualTypeOf<number>();
    expectTypeOf(data.mood).toEqualTypeOf<"on-air" | "off">();
    // @ts-expect-error The default JsonObject index signature must not leak
    data.gloow;
    return render();
  },
});
const mixed = video({
  inputs, duration: 2,
  sample: { mood: "on-air", pods: ["a", "b"] },
  variants: { quiet: { mood: "off" } },
  editions: { square: { size: { width: 80, height: 80 }, render({ data }) {
    expectTypeOf(data.pods).toEqualTypeOf<string[]>();
    return render();
  } } },
  render({ data }) {
    expectTypeOf(data.pulse).toEqualTypeOf<number>();
    expectTypeOf(data.mood).toEqualTypeOf<"on-air" | "off">();
    return render();
  },
});

if (false) {
  // @ts-expect-error Sample values cannot override the schema's control type
  video({ inputs, duration: 1, sample: { mood: "other" }, render });
  // @ts-expect-error Variant patches must match the declared controls
  video({ inputs, duration: 1, variants: { broken: { glow: false } }, render });
  // @ts-expect-error A variant cannot invent fields
  image({ inputs, variants: { broken: { gloow: 3 } }, render });
}

describe("schema inference", () => {
  it("validates untyped controls while preserving application-only data", () => {
    const fromHost = JSON.parse('{"mood":"offline"}');
    expect(() => image({ inputs, sample: fromHost, render })).toThrow(/sample: Input "mood"/);
    expect(() => video({ inputs, duration: 1, variants: { bad: fromHost }, render }))
      .toThrow(/variant "bad": Input "mood"/);
    expect(image({ sample: fromHost, render }).sample).toBe(fromHost);
    fromHost.mood = undefined;
    const events = [{ at: 0.5, type: "pulse" }];
    const definition = video({
      inputs, duration: 1, render,
      sample: { ...fromHost, events },
      variants: { quiet: fromHost },
    });
    expect(definition.sample).toEqual({ ...inputs.defaults(), events });
    expect(definition.variants?.quiet).toEqual({});
    expect(definition.inputs).not.toHaveProperty("events");
  });
  it("preserves control types even if sample specifies one enum value", () => {
    expectTypeOf<DataOf<typeof mixed>["mood"]>().toEqualTypeOf<"on-air" | "off">();
    expectTypeOf<DataOf<typeof schemaOnly>>().toMatchTypeOf<InferInputs<typeof inputs>>();
    expect(mixed.sample).toEqual({ glow: 3, mood: "on-air", pulse: 0, pods: ["a", "b"] });
  });
  it("supports raw schemas and still definitions", () => {
    const a = image({ inputs: inputs.fields, render });
    const b = ogImage({ inputs, render });
    const c = svg({ inputs, render });
    const d = define({ inputs, config: { fps: 24, duration: 2 }, render({ data }) {
      expectTypeOf(data.mood).toEqualTypeOf<"on-air" | "off">();
      return render();
    } });
    expectTypeOf<DataOf<typeof d>["glow"]>().toEqualTypeOf<number>();
    expectTypeOf<DataOf<typeof a>["glow"]>().toEqualTypeOf<number>();
    expectTypeOf<DataOf<typeof b>["pulse"]>().toEqualTypeOf<number>();
    expectTypeOf<DataOf<typeof c>["mood"]>().toEqualTypeOf<"on-air" | "off">();
    expect(a.sample).toEqual(inputs.defaults());
  });
});
