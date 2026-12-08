import { describe, expect, it } from "vitest";
import { applyCodecOptions, buildEncodingOptions } from "./render-encoding.js";

describe("applyCodecOptions (--codec-option key=value)", () => {
  it("parses repeatable key=value tuning options into EncodingOptions", () => {
    const merged = applyCodecOptions(
      { quality: "high" },
      [
        "video-codec=vp9",
        "keyframe-interval=2",
        "fast-start=fragmented",
        "lossless=true",
        "still-quality=90",
      ],
    );
    expect(merged.videoCodec).toBe("vp9");
    expect(merged.keyframeInterval).toBe("2");
    expect(merged.fastStart).toBe("fragmented");
    expect(merged.lossless).toBe(true);
    expect(merged.stillQuality).toBe("90");

    const encoding = buildEncodingOptions(merged);
    expect(encoding?.video?.codec).toBe("vp9");
    expect(encoding?.video?.keyFrameInterval).toBe(2);
    expect(encoding?.mp4?.fastStart).toBe("fragmented");
  });

  it("rejects malformed or unknown codec options", () => {
    expect(() => applyCodecOptions({}, ["missing-equals"])).toThrow(/Expected key=value/);
    expect(() => applyCodecOptions({}, ["nonexistent=1"])).toThrow(/Unknown --codec-option/);
    expect(() => applyCodecOptions({}, ["lossless=maybe"])).toThrow(/requires true or false/);
  });
});
