import { describe, expect, it } from "vitest";
import { diagnoseResvgFailure, sanitizeSvgForResvg } from "./resvg-sanitize.js";

describe("sanitizeSvgForResvg", () => {
  it("clamps oversized userSpaceOnUse filter bounds and feGaussianBlur stdDeviation", () => {
    const svg = `<svg width="1920" height="1080"><defs><filter id="glow" filterUnits="userSpaceOnUse" x="-5000" y="-4000" width="12000" height="9000"><feGaussianBlur stdDeviation="400 250"/></filter></defs><rect width="1920" height="1080" filter="url(#glow)"/></svg>`;
    const safe = sanitizeSvgForResvg(svg, 1920, 1080);
    expect(safe).toContain('stdDeviation="128 128"');
    expect(safe).toContain('width="3840"');
    expect(safe).toContain('height="2160"');
    expect(safe).not.toContain('width="12000"');
  });

  it("clamps extreme off-canvas path and line coordinates", () => {
    const svg = `<svg width="1920" height="1080"><path d="M -999999 500 L 150000 500"/><line x1="-100000" y1="0" x2="250000" y2="100"/></svg>`;
    const safe = sanitizeSvgForResvg(svg, 1920, 1080);
    expect(safe).toContain('d="M -32768 500 L 32768 500"');
    expect(safe).toContain('x1="-32768"');
    expect(safe).toContain('x2="32768"');
  });

  it("diagnoses resvg failures with structured SuperImgError metadata", () => {
    const svg = `<svg><defs><linearGradient id="g"/><linearGradient id="g"/><filter id="f"/></defs><g data-si-entity="hero-card"/></svg>`;
    const err = diagnoseResvgFailure(svg, { width: 1920, height: 1080 }, new Error("unreachable"));
    expect(err.code).toBe("RESVG_RASTERIZE_FAILED");
    expect(err.message).toContain("duplicate SVG IDs (g)");
    expect(err.message).toContain("1 SVG filter(s)");
  });
});
