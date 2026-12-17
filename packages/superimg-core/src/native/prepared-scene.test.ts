import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { compilePreparedScene } from "./prepared-scene.js";

const fixture = (path: string) => fileURLToPath(new URL("../../../../" + path, import.meta.url));
const pulse = fixture("packages/superimg-runtime-conformance/src/fixtures/pulse.media.ts");

it("preserves a live input even when the sample has a numeric default", async () => {
  const scene = await compilePreparedScene(pulse, {
    inputs: { progress: { min: 0, max: 1, default: 0 } },
    variants: { live: { useInput: true }, clock: { useInput: false } },
  });
  expect(scene.frames).toBe(61);
  expect(scene.variants[0]?.bindings[0]).toMatchObject({ expr: expect.arrayContaining(["input:progress"]) });
  expect(scene.variants[1]?.bindings[0]).toMatchObject({ expr: expect.arrayContaining(["progress"]) });
});

it("rejects unbound live inputs and conflicting presets", async () => {
  const inputs = { progress: { min: 0, max: 1, default: 0 } };
  await expect(compilePreparedScene(pulse, { inputs })).rejects.toThrow(/No verified numeric binding/);
  await expect(
    compilePreparedScene(pulse, { inputs, variants: { static: { progress: 1 } } }),
  ).rejects.toThrow(/overlapping inputs/);
});

it("rejects even a single frame of changing text", async () => {
  const dir = await mkdtemp(join(process.cwd(), "prepared-fixture-"));
  try {
    const path = join(dir, "label.media.ts");
    await writeFile(
      path,
      `
      import { video, Frame, Text } from "@foxworth/superimg";
      export default video({
        size: { width: 100, height: 100 }, duration: "17f", fps: 10,
        render(ctx) {
          return Frame({width:100,height:100}, Text({id:"label",size:12},
            ctx.timeline.frame === 7 ? "B" : "A"));
        }
      });
    `,
    );
    await expect(compilePreparedScene(path)).rejects.toThrow(/Unrepresented display-list change.*frame 7/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it("prepares text reflow and rejects indirect or conflicting text inputs", async () => {
  const path = fixture("packages/superimg-runtime-conformance/src/fixtures/prepared-copy.media.ts");
  const program = await compilePreparedScene(path, { text: { title: "title", price: "price" } });
  const fields = program.variants[0]!.layout!.fields;
  expect(fields.find((f) => f.key === "title")!.shifts).toHaveLength(4);
  expect(fields.find((f) => f.key === "price")!.align).toBe("right");
  await expect(compilePreparedScene(path, { text: { title: "detail" } })).rejects.toThrow(
    /Text input|dependent layout/,
  );
  await expect(
    compilePreparedScene(path, {
      text: { title: "title" },
      inputs: { title: { min: 0, max: 1, default: 1 } },
    }),
  ).rejects.toThrow(/Conflicting/);
});

it("shares matched fonts across reflow variants and rejects missing families", async () => {
  const path = fixture("packages/superimg-runtime-conformance/src/fixtures/prepared-layout.media.ts");
  const fonts = [400, 700].map((weight) => ({
    weight,
    family: "Inter",
    path: fixture("packages/superimg-core/assets/fonts/Inter-" + weight + ".ttf"),
  }));
  const options = {
    fonts,
    reflow: true,
    text: { title: "title" },
    variants: { default: {}, other: { price: "Lunch" } },
  };
  const program = await compilePreparedScene(path, options);
  expect(program.metrics).toHaveLength(2);
  for (const v of program.variants) {
    expect(v.layout?.fields.map((f) => f.font)).toEqual([0, 1, 0, 1, 1]);
  }
  await expect(
    compilePreparedScene(path, { ...options, fonts: fonts.map((f) => ({ ...f, family: "Unknown" })) }),
  ).rejects.toThrow(/Missing font/);
  await expect(
    compilePreparedScene(path, { ...options, text: { duplicate: "title", title: "title" } }),
  ).rejects.toThrow(/Duplicate prepared text/);
});

it("rejects a mutable viewport tree rather than freezing screen-dependent code", async () => {
  const dir = await mkdtemp(join(process.cwd(), "prepared-viewport-"));
  try {
    const path = join(dir, "example.media.ts");
    await writeFile(
      path,
      `import {video,Frame} from "@foxworth/superimg";
 export default video({size:{width:200,height:120},fps:30,duration:"2f",render(ctx){
 return Frame({id:"page",width:ctx.timeline.frame ? ctx.width : 200,height:120,fill:"#111111"});
 }});`,
    );
    await expect(compilePreparedScene(path, { reflow: true })).rejects.toThrow(/Viewport-dependent/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it("keeps live constraints separate from director tracks and paint", async () => {
  const program = await compilePreparedScene(
    fixture("examples/apple-swiftui-demo/scene/LowerThird.media.ts"),
    {
      reflow: true,
      text: { name: "speaker", title: "role" },
      inputs: { inset: { min: 8, max: 40, default: 24 } },
    },
  );
  const variant = program.variants[0]!;
  expect(variant.layoutBindings).toContainEqual({ path: [], field: "pad.x", expr: ["input:inset"] });
  expect(variant.layoutBindings?.find((b) => b.field === "gap")).toMatchObject({ track: expect.any(Array) });
  expect(variant.bindings).toContainEqual({ offset: expect.any(Number), track: expect.any(Array) });
});

it.each([
  ["ctx.data.label.length", /text-dependent/],
  ["ctx.timeline.frame ? 'fill' : 80", /animated layout change/],
  ["Math.sqrt(ctx.data.value)", /animated layout change/],
] as const)("rejects unsupported animated width %s", async (width, reason) => {
  const dir = await mkdtemp(join(process.cwd(), "prepared-motion-"));
  try {
    const path = join(dir, "animated.media.ts");
    await writeFile(
      path,
      `import {video,Frame,Text} from "@foxworth/superimg";
      export default video({size:{width:200,height:120},fps:30,duration:"3f",sample:{label:"Example",value:100},
      render(ctx){return Frame({id:"page",width:${width},height:120,fill:"#111111"},
        Text({id:"title",size:12},ctx.data.label));}});`,
    );
    await expect(
      compilePreparedScene(path, {
        reflow: true,
        text: { label: "title" },
        inputs: { value: { min: 64, default: 100, max: 144 } },
      }),
    ).rejects.toThrow(reason);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it("compiles nested motion on layout boxes and leaves matrix insertion to the sampler", async () => {
  const path = fixture("packages/superimg-runtime-conformance/src/fixtures/prepared-transforms.media.ts");
  const scene = await compilePreparedScene(path, { reflow: true, text: { label: "label" } });
  const variant = scene.variants[0]!;
  expect(variant.layoutBindings?.map((b) => b.field)).toEqual(
    expect.arrayContaining(["motion.y", "motion.scale"]),
  );
  expect(variant.layout).toMatchObject({
    transforms: true,
    boxes: expect.arrayContaining([
      expect.objectContaining({
        id: "label",
        clips: [
          { offset: expect.any(Number), radius: false },
          { offset: expect.any(Number), radius: true },
        ],
      }),
    ]),
  });
});

it("indexes a fitted scene without requiring live text and rejects conflicting sizing modes", async () => {
  const scene = await compilePreparedScene(pulse, { fit: "cover" });
  expect(scene.variants[0]?.layout).toMatchObject({ fit: "cover", fields: [], boxes: expect.any(Array) });
  await expect(compilePreparedScene(pulse, { fit: "contain", reflow: true })).rejects.toThrow(
    /either reflow/,
  );
});
