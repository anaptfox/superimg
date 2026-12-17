// Qualify the delivered offline file through its real game and movie controls.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { launchWebKit } from "../../../scripts/webkit-runner.mjs";
import { catalog } from "./catalog";
import { duration, fps } from "./game";

const url = pathToFileURL(resolve(import.meta.dirname, "output/index.html")).href;
const browser = await launchWebKit();
const last = duration - 1 / fps;
async function verifyStudy(entry: (typeof catalog)[number]) {
  const page = await browser.newPage({ viewport: { width: 900, height: 760 } });
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  try {
    await page.context().setOffline(true);
    await page.goto(url);
    await page.locator("#study").selectOption({ label: entry.style });
    await page.locator("#start:enabled").waitFor();
    await page.locator("#mode").click();
    await page.waitForFunction(() => {
      const v = document.querySelector("video")!;
      return v.videoWidth === 768 && v.videoHeight === 432 && Math.abs(v.duration - 8) < 0.001 && v.currentTime > 0;
    });
    await page.locator("#mode").click();
    await page.locator("#start").click();
    // The status clock is the game clock presented to a player. Deliver
    // pointer inputs through the same buttons a user can press.
    for (const [index, { at, action }] of entry.study.demo.entries()) {
      await page.waitForFunction(t => Number(document.querySelector("#time")!.textContent!.split(" ")[0]) >= t, at);
      if (index % 2 === 0) await page.getByRole("button", { name: action, exact: true }).click();
      else await page.keyboard.press(String(entry.study.controls.indexOf(action) + 1));
    }
    await page.waitForFunction(() => document.querySelector("#pause")!.hasAttribute("hidden"));
    const won = await page.locator("#status").innerText();
    assert.equal(won, entry.study.outcome(last, entry.study.demo));
    const winningPicture = await page.locator("#stage").screenshot();
    await page.locator("#start").click();
    await page.locator("#pause").click();
    const clock = await page.locator("#time").innerText();
    await page.waitForTimeout(140);
    assert.equal(await page.locator("#time").innerText(), clock);
    await page.locator("#pause").click();
    await page.waitForFunction(() => document.querySelector("#pause")!.hasAttribute("hidden"));
    const missed = await page.locator("#status").innerText();
    assert.equal(missed, entry.study.outcome(last, []));
    assert.notEqual(won, missed);
    assert(!(await page.locator("#stage").screenshot()).equals(winningPicture), "Winning and missed endings need distinct art");
    assert.deepEqual(errors, []);
    console.log(entry.style, "·", won, "·", missed);
  } finally {
    await page.close();
  }
}

try {
  for (let i = 0; i < catalog.length; i += 2) {
    await Promise.all(catalog.slice(i, i + 2).map(verifyStudy));
  }
} finally {
  await browser.close();
}
