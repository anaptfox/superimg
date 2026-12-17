import { describe, expect, it } from "vitest";
import { storyboard } from "./storyboard.js";

describe("storyboard", () => {
  it("freezes story metadata and beat definitions", () => {
    const story = storyboard({
      question: "How does deterministic verification catch collateral regressions?",
      beats: {
        hook: { purpose: "Establish the badge edit goal", focus: "badge" },
        inspect: {
          purpose: "Highlight the unexpected neighbor jump",
          focus: "neighbor",
          invariant: "neighbor remains stationary",
          sampleAt: 0.75,
        },
        resolve: { purpose: "Confirm clean pass", sampleAt: 1 },
      },
    });

    expect(story.question).toBe("How does deterministic verification catch collateral regressions?");
    expect(story.beatNames).toEqual(["hook", "inspect", "resolve"]);
    expect(Object.isFrozen(story)).toBe(true);
    expect(Object.isFrozen(story.beats)).toBe(true);
    expect(Object.isFrozen(story.beatNames)).toBe(true);
    expect(Object.isFrozen(story.beats.hook)).toBe(true);
  });

  it("maps beats onto concrete review frames using schedule ranges and sampleAt", () => {
    const story = storyboard({
      question: "Why does logarithmic zoom feel smoother?",
      beats: {
        establish: { purpose: "Show full canvas", focus: "canvas", sampleAt: 0 },
        pushIn: { purpose: "Zoom into target node", focus: "node-a" }, // defaults to 0.5
        hold: { purpose: "Hold on detail", sampleAt: 0.8 },
        singleFrame: { purpose: "Snap cut", sampleAt: 0.9 },
        endCap: { purpose: "Final lockup", sampleAt: 1 },
      },
    });

    const ranges = {
      establish: { from: 0, until: 30 },
      pushIn: { from: 30, until: 90 },
      hold: { from: 90, until: 100 },
      singleFrame: { from: 100, until: 101 },
      endCap: { from: 101, until: 120 },
    };

    const frames = story.reviewFrames({ range: (name) => ranges[name] });

    expect(frames).toEqual([
      { beat: "establish", frame: 0, purpose: "Show full canvas", focus: "canvas" },
      { beat: "pushIn", frame: 60, purpose: "Zoom into target node", focus: "node-a" },
      { beat: "hold", frame: 98, purpose: "Hold on detail" },
      { beat: "singleFrame", frame: 100, purpose: "Snap cut" },
      { beat: "endCap", frame: 119, purpose: "Final lockup" },
    ]);
  });
});
