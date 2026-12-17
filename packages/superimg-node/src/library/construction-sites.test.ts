import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { inspectTrajectories } from "@superimg/core/runtime";
import { loadNodeMediaValue } from "./source.js";
import { constructionSites } from "./construction-sites.js";

it("locates aliased constructors and shared vector paths from captured source after a disk edit", async () => {
  const root = await mkdtemp(join(tmpdir(), "sites-"));
  try {
    await writeFile(join(root, "clip.media.ts"), `import { video } from '@foxworth/superimg'
      import { art } from './draw'
      export default video({size:{width:200,height:160}, duration:'1s', fps:30, render:art})`);
    await writeFile(join(root, "draw.ts"), `import { Frame as Box, Vector, vector as v } from '@foxworth/superimg'
export function art() {
  return Box({width:200,height:160},
    Box({entity:'badge',width:20,height:20,semantic:{origin:{file:'brief.md',line:8}}}),
    Vector({width:110,height:100}, ...[1,2,3].map(i=>
      v.path({id:\`mark-\${i}\`,d:'M 0 0 L 10 10',stroke:'red'}))))
}`);
    const loaded = await loadNodeMediaValue(root, "clip");
    if (loaded.value.kind !== "media") throw Error("expected media");
    await writeFile(join(root, "draw.ts"), "// changed after loading");
    const r = inspectTrajectories(loaded.value, { times: [0, .5] });
    const sites = constructionSites(loaded, r);
    const badge = r.trajectories.find(t=>t.entity==="badge")!.samples[0]!;
    expect(sites.get(badge)).toEqual({ file: "draw.ts", line: 4, column: 5, sharedBy: 1 });
    expect(badge.origin).toEqual({ file: "brief.md", line: 8 });
    const mark = r.trajectories.find(t=>t.entity==="mark-2")!.samples[1]!;
    expect(sites.get(mark)).toEqual({ file: "draw.ts", line: 6, column: 7, sharedBy: 3 });
    expect(mark.origin).toBeUndefined();
  } finally { await rm(root, { recursive: true, force: true }); }
});

it("withholds ambiguous, spread and shadowed call sites", async () => {
  const root = await mkdtemp(join(tmpdir(), "sites-"));
  try {
    await writeFile(join(root, "clip.media.ts"), `import { video, Frame, Text } from '@foxworth/superimg'
      function helper(Text) { return Text({ id:'mark', size:14 },'A') }
      export default video({size:{width:200,height:160},duration:'1s',fps:30,
        render(ctx){return Frame({width:200,height:160},
          ctx.time.frame === 0 ? Frame({id:'dup',width:60,height:20}) : Frame({id:'dup',width:30,height:25}),
          Frame({id:'spread',...{width:40,height:30}}),
          Frame({width:70,height:70},helper(Text)))}})`);
    const loaded = await loadNodeMediaValue(root, "clip");
    if (loaded.value.kind !== "media") throw Error("expected media");
    const report = inspectTrajectories(loaded.value, {times:[0]});
    expect(report.trajectories.map(t=>t.entity)).toEqual(expect.arrayContaining(["dup","spread","mark"]));
    expect(constructionSites(loaded, report).size).toBe(0);
  } finally { await rm(root, { recursive: true, force: true }); }
});
