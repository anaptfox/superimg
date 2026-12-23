import { it, expect } from "vitest";
import { video } from "@superimg/types";
import { Html } from "@superimg/stdlib/tree";
import { sequence } from "./sequence.js";
import { together } from "./together.js";
import { planComposition } from "./plan.js";

const size = { width: 320, height: 180 };
const options = { size, fps: 30 };
const clip = video({ size, fps: 24, duration: "24f", render: () => Html({width:"fill",height:"fill",html:"hello"}) });

it("normalizes named children and preserves occurrence trims", () => {
  const trim = { in: "0f", out: "12f" } as const;
  expect(sequence({intro:clip,cut:{content:clip,trim}})).toEqual(sequence([
    {id:"intro",content:clip},{id:"cut",content:clip,trim}
  ]));
  expect(() => sequence({"10":clip})).toThrow(/Numeric/);
});
it("resolves overlays at the parent size with an explicit hold override", () => {
  for(const end of ["hide","hold"] as const){
    const children = {clip, short:{content:clip,trim:{out:"12f" as const}}};
    const group = end==="hide"?together(children):together(children,{end});
    const placed = together(Object.entries(children).map(([id,item])=>({
      id,...("content" in item?item:{content:item}),fit:"contain" as const,rect:{x:0,y:0,...size}
    })),{end});
    expect(planComposition(group,options).leaves).toEqual(planComposition(placed,options).leaves);
  }
});
