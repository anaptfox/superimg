// Test-only WebKit host for trusted Vite fixtures. Production export never evaluates world scripts.
import type { PreparedNativeModuleSet } from "@superimg/types";
import { launchWebKit } from "../../../scripts/webkit-runner.mjs";

export async function sampleWorld(set: PreparedNativeModuleSet): Promise<number[]> {
  const entry = set.outputs.find(file => file.type === "chunk" && file.isEntry && file.fileName !== "__superimg_bridge__.js");
  if (!entry) throw new Error("Missing world entry");
  const browser = await launchWebKit();
  try {
    const page = await browser.newPage();
    const origin = "http://fixture.invalid/";
    await page.route(origin, route => route.fulfill({ contentType: "text/html", body: `<canvas width=32 height=32></canvas><script>window.loadWorld = () => import(${JSON.stringify(origin + entry.fileName)})</script>` }));
    for (const file of set.outputs) {
      await page.route(origin + file.fileName, route => route.fulfill(file.type === "chunk"
        ? { contentType: "text/javascript", body: file.code }
        : { contentType: "application/octet-stream", body: Buffer.from(file.source) }));
    }
    await page.goto(origin);
    return await page.evaluate(async () => {
      const canvas = document.querySelector("canvas")!;
      const host = window as Window & { loadWorld(): Promise<{ default: { create(input: { canvas: HTMLCanvasElement }): Promise<{ sample(): void; dispose(): void }> } }> };
      const world = await (await host.loadWorld()).default.create({ canvas });
      try {
        await world.sample();
        return [...canvas.getContext("2d")!.getImageData(0, 0, 1, 1).data];
      } finally {
        await world.dispose();
      }
    });
  } finally {
    await browser.close();
  }
}
