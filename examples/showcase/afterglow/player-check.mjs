import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { launchWebKit } from "../../../scripts/webkit-runner.mjs";
const output = resolve(process.env.SUPERIMG_PIXEL_OUTPUT || "output");
const browser = await launchWebKit();
try {
  const page = await browser.newPage({ viewport: { width: 720, height: 760 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(pathToFileURL(resolve(output, "Afterglow-II.html")).href);
  const movie = page.locator("#film");
  await movie.evaluate((v) => {
    v.muted = true;
  });
  await page.locator("#watch").click();
  await page.waitForFunction(
    () => document.querySelector("video").currentTime > 0.1,
    null,
    { timeout: 12000 },
  );
  const time = await movie.evaluate((v) => v.duration);
  assert.ok(Math.abs(time - 42) < 0.1);
  const canvas = page.locator("#grid");
  const pixel = (x, y) =>
    page.evaluate(
      ([x, y]) =>
        Array.from(
          document
            .querySelector("canvas")
            .getContext("2d")
            .getImageData(x, y, 1, 1).data,
        ),
      [x, y],
    );
  await page.locator('[data-time="12.2"]').click();
  assert.ok(await canvas.isVisible());
  assert.ok(await movie.evaluate((v) => v.paused));
  const noon = await pixel(234, 46);
  await page.locator('[data-time="16"]').click();
  assert.notDeepEqual(await pixel(234, 46), noon);
  const box = await canvas.boundingBox();
  await canvas.click({
    position: { x: (box.width * 107.5) / 320, y: (box.height * 63.5) / 180 },
  });
  assert.match(await page.locator("#info").innerText(), /31.*33 cells/);
  await page.locator("#ink").evaluate((el) => {
    el.value = "#e048ff";
    el.dispatchEvent(new Event("input"));
  });
  assert.deepEqual(await pixel(107, 63), [224, 72, 255, 255]);
  assert.deepEqual(await pixel(234, 132), [224, 72, 255, 255]);
  await page.locator("#glint").click();
  assert.equal(await page.locator("#solo").innerText(), "Show all");
  await page.locator('[data-time="19.1"]').click();
  await page.locator("#watch").click();
  assert.ok(await movie.isVisible());
  assert.deepEqual(errors, []);
  console.log(
    "WebKit playback, palette swap, eye selection, linked mast recolor, isolation and resume passed",
  );
} finally {
  await browser.close();
}
