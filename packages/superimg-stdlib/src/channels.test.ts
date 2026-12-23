import { describe, expect, it } from "vitest";
import { channels } from "./channels.js";

describe("channels", () => {
  it("samples named writers deterministically", () => {
    const sample = channels({ b: (t) => ({ y: t * 2 }), a: (t) => ({ x: t }) });
    expect(sample(3)).toEqual({ x: 3, y: 6 });
    expect(sample(1)).toEqual({ x: 1, y: 2 });
  });
  it("rejects conflicting writers and invalid time", () => {
    expect(() => channels({ a: () => ({ x: 1 }), b: () => ({ x: 2 }) })(0)).toThrow(/conflicting channel writers/);
    expect(() => channels({ a: () => ({}) })(NaN)).toThrow(/finite/);
  });
});

import { reach } from "./figure.js";
it("reconstructs a target on either bend and rejects unreachable points", () => {
  for (const bend of [1,-1] as const) {
    const { shoulder, elbow } = reach({x:0,y:0},{x:3,y:4},4,4,bend);
    expect(4*Math.cos(shoulder)+4*Math.cos(shoulder+elbow)).toBeCloseTo(3);
    expect(4*Math.sin(shoulder)+4*Math.sin(shoulder+elbow)).toBeCloseTo(4);
  }
  expect(() => reach({x:0,y:0},{x:9,y:0},4,4)).toThrow(/Unreachable/);
});
