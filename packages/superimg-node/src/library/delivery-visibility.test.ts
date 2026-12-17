import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  BufferTarget,
  Mp4OutputFormat,
  Output,
  Quality,
  VideoSample,
  VideoSampleSource,
} from "mediabunny";
import { registerMediabunnyServer } from "@mediabunny/server";
import { checkDeliveredVisibility } from "./delivery-visibility.js";
import type { MovieReviewClock, RawMovie } from "./open-movie.js";

registerMediabunnyServer();

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

type Rgba = readonly [number, number, number, number];

interface SyntheticSpec {
  readonly width?: number;
  readonly height?: number;
  readonly fps?: number;
  readonly totalFrames?: number;
  readonly leftColor: Rgba;
  readonly rightColor: Rgba;
}

async function makeRawMovie(spec: SyntheticSpec): Promise<RawMovie> {
  const width = spec.width ?? 64;
  const height = spec.height ?? 32;
  const fps = spec.fps ?? 12;
  const totalFrames = spec.totalFrames ?? 4;
  const clock: MovieReviewClock = { width, height, fps, totalFrames };

  const target = new BufferTarget();
  const output = new Output({ target, format: new Mp4OutputFormat() });
  const picture = new VideoSampleSource({ codec: "avc", quality: new Quality("high") });
  output.addVideoTrack(picture, { frameRate: fps });
  await output.start();

  const halfWidth = Math.floor(width / 2);
  for (let frame = 0; frame < totalFrames; frame++) {
    const rgba = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const color = x < halfWidth ? spec.leftColor : spec.rightColor;
        const offset = (y * width + x) * 4;
        rgba[offset] = color[0];
        rgba[offset + 1] = color[1];
        rgba[offset + 2] = color[2];
        rgba[offset + 3] = color[3];
      }
    }
    const sample = new VideoSample(rgba, {
      format: "RGBA",
      codedWidth: width,
      codedHeight: height,
      timestamp: frame / fps,
      duration: 1 / fps,
    });
    try {
      await picture.add(sample);
    } finally {
      sample.close();
    }
  }

  await output.finalize();
  return {
    kind: "bytes",
    bytes: new Uint8Array(target.buffer!),
    clock,
  };
}

describe("checkDeliveredVisibility", () => {
  const dark: Rgba = [16, 16, 24, 255];
  const brightRed: Rgba = [240, 20, 20, 255];
  const brightGreen: Rgba = [20, 240, 20, 255];

  it("passes when the target probe visibly changes and the control probe stays stable", async () => {
    const before = await makeRawMovie({ leftColor: dark, rightColor: dark });
    const after = await makeRawMovie({ leftColor: brightRed, rightColor: dark });

    const report = await checkDeliveredVisibility(before, after, {
      frames: { from: 0, until: 3 },
      probes: [
        { id: "target-left", x: 16, y: 16, role: "target", channel: "r" },
        { id: "control-right", x: 48, y: 16, role: "control", channel: "r" },
      ],
    });

    expect(report.status).toBe("pass");
    expect(report.framesChecked).toBe(3);
    expect(report.beforeSha256).toBe(sha256(before.bytes));
    expect(report.afterSha256).toBe(sha256(after.bytes));
    expect(report.firstFailure).toBeUndefined();
    expect(report.observations).toHaveLength(6);

    const targetObs = report.observations.filter((o) => o.probeId === "target-left");
    const controlObs = report.observations.filter((o) => o.probeId === "control-right");
    expect(targetObs.every((o) => o.delta > 150)).toBe(true);
    expect(controlObs.every((o) => o.absDelta < 15)).toBe(true);
  });

  it("fails when the target probe does not visibly change (e.g. occluded by a shade)", async () => {
    const before = await makeRawMovie({ leftColor: dark, rightColor: dark });
    const after = await makeRawMovie({ leftColor: dark, rightColor: dark });

    const report = await checkDeliveredVisibility(before, after, {
      frames: { from: 0, until: 2 },
      probes: [
        { id: "window-04", x: 16, y: 16, role: "target", channel: "luma" },
        { id: "window-06", x: 48, y: 16, role: "control", channel: "luma" },
      ],
    });

    expect(report.status).toBe("fail");
    expect(report.framesChecked).toBe(2);
    expect(report.firstFailure).toMatchObject({
      frame: 0,
      probeId: "window-04",
      role: "target",
      channel: "luma",
      threshold: 25,
    });
  });

  it("fails when a control probe changes beyond maxControlDelta (collateral visible change)", async () => {
    const before = await makeRawMovie({ leftColor: dark, rightColor: dark });
    const after = await makeRawMovie({ leftColor: brightRed, rightColor: brightGreen });

    const report = await checkDeliveredVisibility(before, after, {
      frames: { from: 1, until: 3 },
      probes: [
        { id: "target-left", x: 16, y: 16, size: 3, role: "target", channel: "r" },
        { id: "control-right", x: 48, y: 16, size: 3, role: "control", channel: "g" },
      ],
      minTargetDelta: 100,
      maxControlDelta: 20,
    });

    expect(report.status).toBe("fail");
    expect(report.framesChecked).toBe(2);
    expect(report.firstFailure).toMatchObject({
      frame: 1,
      probeId: "control-right",
      role: "control",
      channel: "g",
      threshold: 20,
    });
  });

  it("returns incomplete for out-of-range frames, mismatched dimensions, or out-of-bounds probes", async () => {
    const before = await makeRawMovie({ leftColor: dark, rightColor: dark, totalFrames: 3 });
    const afterShort = await makeRawMovie({ leftColor: brightRed, rightColor: dark, totalFrames: 2 });
    const afterWide = await makeRawMovie({
      width: 96,
      height: 32,
      leftColor: brightRed,
      rightColor: dark,
      totalFrames: 3,
    });

    const outOfRange = await checkDeliveredVisibility(before, afterShort, {
      frames: { from: 0, until: 3 },
      probes: [{ id: "t", x: 16, y: 16, role: "target" }],
    });
    expect(outOfRange.status).toBe("incomplete");

    const mismatchedSize = await checkDeliveredVisibility(before, afterWide, {
      frames: { from: 0, until: 2 },
      probes: [{ id: "t", x: 16, y: 16, role: "target" }],
    });
    expect(mismatchedSize.status).toBe("incomplete");
    expect(mismatchedSize.reason).toContain("dimensions");

    const outOfBoundsProbe = await checkDeliveredVisibility(before, before, {
      frames: { from: 0, until: 2 },
      probes: [{ id: "edge", x: 0, y: 0, size: 5, role: "target" }],
    });
    expect(outOfBoundsProbe.status).toBe("incomplete");
    expect(outOfBoundsProbe.reason).toContain("exceeds movie bounds");

    const emptyProbes = await checkDeliveredVisibility(before, before, {
      frames: { from: 0, until: 2 },
      probes: [],
    });
    expect(emptyProbes.status).toBe("incomplete");
  });
});
