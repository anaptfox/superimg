import assert from "node:assert/strict";
import { launchWebKit } from "../../scripts/webkit-runner.mjs";
import { createServer } from "vite";

const server = await createServer({
  root: import.meta.dirname, configFile: false, server: { host: "127.0.0.1", port: 0 },
});
let browser;
try {
  await server.listen();
  browser = await launchWebKit();
  const page = await browser.newPage({ viewport: { width: 1200, height: 1350 } });
  page.setDefaultTimeout(12_000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(server.resolvedUrls.local[0]);
  await page.getByText(/3 of 4 pass/).waitFor();
  assert.equal(await page.locator("article").count(), 4);
  const flagged = page.locator('[data-check="review"]');
  assert.match(await flagged.locator("h2").innerText(), /square.*night/i);
  await flagged.getByText("headline", { exact: true }).click();
  await flagged.getByRole("button", { name: /now overlaps "stamp"/ }).click();
  await flagged.locator(".overlay > div").first().waitFor();
  assert.equal(await flagged.locator(".overlay > div").count(), 4);
  if (process.env.SCREENSHOT) await page.screenshot({ path: process.env.SCREENSHOT, fullPage: true });
  await flagged.getByRole("button", { name: "#headline" }).first().click();
  assert.equal(await page.locator("#headline:focus").count(), 1);
  await page.getByRole("button", { name: /Try/ }).click();
  await page.getByText(/4 of 4 pass/).waitFor();
  assert.equal(await flagged.count(), 0);
  assert.equal(await page.locator(".overlay > div").count(), 0);
  assert.deepEqual(errors, []);
  console.log("Square night overlap, four highlights, source focus and correction passed.");
} finally {
  await browser?.close();
  await server.close();
}
