import { describe, expect, it } from "vitest";
import { isSuperImgError, SuperImgError } from "../results.js";
import { RuntimeInfrastructureError } from "../runtime.js";

describe("isSuperImgError", () => {
  it("matches instances and an optional code", () => {
    const error = new SuperImgError(
      "Render cancelled",
      "RUNTIME_CANCELLED",
      { operation: "render" },
      "Retry rendering.",
    );
    expect(isSuperImgError(error)).toBe(true);
    expect(isSuperImgError(error, "RUNTIME_CANCELLED")).toBe(true);
    expect(isSuperImgError(error, "RUNTIME_DISPOSED")).toBe(false);
    expect(isSuperImgError(new RuntimeInfrastructureError("down"), "RUNTIME_INFRASTRUCTURE_ERROR")).toBe(true);
  });

  it("matches a duplicated module copy by name and code", () => {
    const foreign = Object.assign(new Error("Render cancelled"), {
      name: "RuntimeCancelledError",
      code: "RUNTIME_CANCELLED",
      details: { operation: "render" },
      suggestion: "Retry rendering.",
    });
    expect(foreign instanceof SuperImgError).toBe(false);
    expect(isSuperImgError(foreign, "RUNTIME_CANCELLED")).toBe(true);
    expect(isSuperImgError(foreign, "RUNTIME_DISPOSED")).toBe(false);
  });

  it("rejects values that only share a name or a Node error code", () => {
    expect(isSuperImgError(new Error("nope"))).toBe(false);
    expect(isSuperImgError(Object.assign(new Error("missing file"), { code: "ENOENT" }))).toBe(false);
    expect(isSuperImgError({ name: "SuperImgError", code: "RUNTIME_CANCELLED" })).toBe(false);
    expect(isSuperImgError(null)).toBe(false);
    expect(isSuperImgError("RUNTIME_CANCELLED")).toBe(false);
  });
});
