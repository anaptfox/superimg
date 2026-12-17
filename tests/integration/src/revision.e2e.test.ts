import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { Frame, video } from "@foxworth/superimg";
import { replaceOccurrence, sequence, time } from "@foxworth/superimg/compose";
import { expect, it } from "vitest";
import { cutAddress } from "../../../examples/composed/cut-address.js";

const size = { width: 160, height: 90 };
const shot = (fps: number, duration: `${number}f`) => video({
  size, fps, duration, render: () => Frame(size),
});
const output = { size, fps: 60 };
const story = sequence([
  { id: "task", content: shot(24, "24f") },
  { id: "title", content: shot(30, "30f") },
]);
const cue = { from: "task", to: "title", offsetFrames: 3, leadFrames: 12 };

it("anchors motion and sound to the same output frame across mixed rates and replacement", () => {
  const schedule = time(story, output).composition!.schedule;
  const landing = cutAddress(schedule, cue);
  expect(landing).toMatchObject({ start: 51, cut: 60, frame: 63, seconds: 63 / 60 });
  expect(landing.sample(60)).toEqual({ hit: false, delta: -3, progress: 0.75 });
  expect(landing.sample(63)).toEqual({ hit: true, delta: 0, progress: 1 });
  const revised = replaceOccurrence(story, "task", shot(24, "36f"));
  const next = cutAddress(time(revised, output).composition!.schedule, cue);
  expect(next).toMatchObject({ start: 81, cut: 90, frame: 93, seconds: 93 / 60 });
  expect(next.sample(63).hit).toBe(false);
  expect(() => cutAddress(schedule, { ...cue, leadFrames: 3 })).toThrow(/approach/);
  expect(() => cutAddress(schedule, { ...cue, offsetFrames: 0.5 })).toThrow(/whole/);
  const first = schedule.leaves[0]!;
  expect(() => cutAddress({ ...schedule, leaves: [...schedule.leaves, first] }, cue)).toThrow(/unique/);
  const overlap = { ...first, path: "overlay" };
  expect(() => cutAddress({ ...schedule, leaves: [...schedule.leaves, overlap] }, cue)).toThrow(/simultaneous/);
});

it("checks the speaker edit, then locates a flash and late click in CLI deliveries", () => {
  const script = resolve(import.meta.dirname, "../../../packages/superimg-node-public/revision.e2e.mjs");
  const report = execFileSync(process.execPath, [script], { timeout: 180_000, encoding: "utf8" });
  expect(report).toContain('"flashes":[37],"onset":36');
  expect(report).toContain('"speakerFrames":1080');
}, 190_000);
