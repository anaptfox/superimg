import assert from "node:assert/strict";
import { launchWebKit } from "../../scripts/webkit-runner.mjs";
import { createServer } from "vite";
import { planOutputs } from "@foxworth/superimg/runtime";
import { film } from "./show.mts";

assert.throws(() => planOutputs(film, { for: ["400x400.mp4"] }), /square/i);

const server = await createServer({
  root: import.meta.dirname, configFile: false, server: { host: "127.0.0.1", port: 0 },
});
const browser = await launchWebKit();
try {
  await server.listen();
  const page = await browser.newPage();
  await page.goto(server.resolvedUrls!.local[0]!);
  const stage = page.locator("#stage");
  await page.locator("#day[aria-pressed=true]").waitFor();
  const matinee = await stage.screenshot();
  await page.locator("#night").click();
  await page.locator("#night[aria-pressed=true]").waitFor();
  assert.notDeepEqual(await stage.screenshot(), matinee);

  // Decode real exports separately. Sample one arch leg or the paper behind
  // the replay to verify the frames changed between the opening and end.
  await page.evaluate(async () => {
    for (const [name, size] of [["still-default.png", 400], ["mark-default.svg", 200]] as const) {
      const image = new Image();
      image.src = "output/" + name;
      await image.decode();
      if (image.width !== size || image.height !== size) throw new Error(name);
    }
    async function play(name: string, width: number, height: number, seconds: number, x: number, y: number) {
      const video = document.createElement("video");
      video.src = "output/" + name + ".mp4";
      video.muted = true;
      const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
      const read = () => {
        ctx.drawImage(video, x, y, 1, 1, 0, 0, 1, 1);
        return ctx.getImageData(0, 0, 1, 1).data[1]!;
      };
      await video.play();
      const first = read();
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(name + " stalled")), 15000);
        video.onended = () => { clearTimeout(timer); resolve(); };
      });
      if (video.videoWidth !== width || video.videoHeight !== height ||
          Math.abs(video.duration - seconds) > 1 / 24 || first - read() < 90) throw new Error(name);
    }
    await Promise.all([
      play("film-default", 640, 360, 8, 373, 254),
      play("film-vertical", 360, 640, 8, 44, 286),
      play("replay-default", 640, 360, 4, 5, 5),
    ]);
  });
  console.log("Checked the interactive ticket, PNG, SVG and three MP4s.");
} finally {
  await browser.close();
  await server.close();
}
