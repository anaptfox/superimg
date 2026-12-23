import { it, expect } from "vitest";
import { VariantReuseCache, variantDependencyKey } from "./variants.js";
import { Text } from "@superimg/stdlib/tree";

it("matches 100 full renders and invalidates same-path revisions and resource kind", () => {
  const cache = new VariantReuseCache<string>(10);
  const render = (source:string) => JSON.stringify(Text({size:20},source));
  for (let i=0;i<100;i++) {
    const source = "edition "+(i%10);
    const key = {source,renderer:"tree-1",assets:{logo:new Uint8Array([1])}};
    if(i>=10) expect(cache.get(key)).toBe(render(source));
    cache.set(key,render(source));
    expect(cache.get({...key,assets:{logo:new Uint8Array([2])}})).toBeUndefined();
    expect(variantDependencyKey(key)).not.toEqual(variantDependencyKey({source,renderer:key.renderer,fonts:key.assets}));
  }
  cache.set({source:"extra",renderer:"tree-1"},"value");
  expect(cache.size).toBe(10);
  expect(cache.get({source:"edition 0",renderer:"tree-1",assets:{logo:new Uint8Array([1])}})).toBeUndefined();
});
