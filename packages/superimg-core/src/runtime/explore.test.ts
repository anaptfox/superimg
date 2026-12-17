import { describe, expect, it, vi } from "vitest";
import {
  describeExploreAxes,
  explore,
  type ExploreDecision,
} from "./explore.js";

function bytesOf(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function decision(overrides: Partial<ExploreDecision> = {}): ExploreDecision {
  return {
    pass: true,
    reason: "ok",
    evidence: "frame-0",
    observed: 4,
    planned: 4,
    ...overrides,
  };
}

describe("explore", () => {
  it("expands typed axes within budget and classifies eligible, rejected, and incomplete rows", async () => {
    const saved = new Map<string, Uint8Array>();

    const report = await explore({
      id: "hero-grid",
      axes: {
        theme: ["light", "dark"],
        scale: [1, 2],
        caption: [false, true],
      },
      budget: 8,
      savePoster: (fingerprint, bytes) => {
        saved.set(fingerprint, bytes);
      },
      evaluate: async (choice) => {
        // Compile-time check that ExploreChoice preserves literal axis types.
        const _theme: "light" | "dark" = choice.theme;
        const _scale: 1 | 2 = choice.scale;
        const _caption: boolean = choice.caption;
        const poster = bytesOf(`${_theme}-${_scale}-${_caption}`);

        if (_theme === "dark" && _scale === 2 && _caption) {
          return { poster, check: decision({ pass: true, observed: 2, planned: 4, reason: "partial" }) };
        }
        if (_theme === "dark" && _scale === 1) {
          return { poster, check: decision({ pass: false, reason: "contrast-too-low" }) };
        }
        return { poster, check: decision({ pass: true, reason: "clean" }) };
      },
    });

    expect(report.id).toBe("hero-grid");
    expect(report.count).toBe(8);
    expect(report.uniquePosters).toBe(8);
    expect(saved.size).toBe(8);
    expect(report.eligible).toBe(5);
    expect(report.rejected).toBe(2);
    expect(report.incomplete).toBe(1);
    expect(report.eligible + report.rejected + report.incomplete).toBe(report.count);
    expect(report.rows).toHaveLength(8);
    expect(new Set(report.rows.map((row) => row.id)).size).toBe(8);
    for (const row of report.rows) {
      expect(row.id).toMatch(/^hero-grid-[0-9a-f]{12}$/);
      expect(row.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it("produces deterministic candidate IDs regardless of axis key declaration order", async () => {
    const evalPass = () => ({ poster: bytesOf("same"), check: decision() });

    const first = await explore({
      id: "order-test",
      axes: { z: ["a", "b"], a: [1, 2] },
      budget: 4,
      evaluate: evalPass,
    });
    const second = await explore({
      id: "order-test",
      axes: { a: [1, 2], z: ["a", "b"] },
      budget: 4,
      evaluate: evalPass,
    });

    expect(first.rows.map((r) => r.id)).toEqual(second.rows.map((r) => r.id));
    expect(first.rows.map((r) => r.choice)).toEqual(second.rows.map((r) => r.choice));
  });

  it("supports empty axes as a single empty choice when budget >= 1", async () => {
    const evaluate = vi.fn(async () => ({
      poster: bytesOf("single"),
      check: decision(),
    }));

    const report = await explore({
      id: "empty-axes",
      axes: {},
      budget: 1,
      evaluate,
    });

    expect(evaluate).toHaveBeenCalledTimes(1);
    expect(evaluate).toHaveBeenCalledWith({});
    expect(report.count).toBe(1);
    expect(report.eligible).toBe(1);
    expect(report.uniquePosters).toBe(1);
  });

  it("validates budget is a positive safe integer before evaluating any candidate", async () => {
    const evaluate = vi.fn(async () => ({
      poster: bytesOf("x"),
      check: decision(),
    }));

    const invalidBudgets = [0, -1, -100, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1];

    for (const budget of invalidBudgets) {
      await expect(
        explore({
          id: "bad-budget",
          axes: { a: [1] },
          budget,
          evaluate,
        }),
      ).rejects.toThrow(RangeError);
    }

    expect(evaluate).not.toHaveBeenCalled();
  });

  it("refuses over-budget expansions with RangeError before evaluating any candidate", async () => {
    const evaluate = vi.fn(async () => ({
      poster: bytesOf("never"),
      check: decision(),
    }));
    const savePoster = vi.fn(async () => {});

    await expect(
      explore({
        id: "too-big",
        axes: {
          a: [1, 2, 3, 4],
          b: ["x", "y", "z"],
          c: [true, false],
        },
        budget: 23,
        savePoster,
        evaluate,
      }),
    ).rejects.toThrow(RangeError);

    expect(evaluate).not.toHaveBeenCalled();
    expect(savePoster).not.toHaveBeenCalled();
  });

  it("validates every axis is non-empty, finite when numeric, and unique", async () => {
    const evaluate = vi.fn(async () => ({
      poster: bytesOf("never"),
      check: decision(),
    }));

    const badAxes = [
      { empty: [] },
      { nanAxis: [1, Number.NaN] },
      { infAxis: [1, Number.POSITIVE_INFINITY] },
      { negInfAxis: [Number.NEGATIVE_INFINITY] },
      { dupStrings: ["a", "b", "a"] },
      { dupNumbers: [1, 2, 1] },
      { dupBooleans: [true, true] },
      { signedZero: [-0, 0] },
    ];

    for (const axes of badAxes) {
      await expect(
        explore({
          id: "bad-axis",
          axes,
          budget: 10,
          evaluate,
        }),
      ).rejects.toThrow(/invalid axis/);
    }

    expect(evaluate).not.toHaveBeenCalled();
  });

  it("deduplicates savePoster by SHA-256 fingerprint while always evaluating every candidate independently", async () => {
    const sharedPoster = bytesOf("identical-thumbnail-bytes");
    const altPoster = bytesOf("distinct-thumbnail-bytes");
    const savePoster = vi.fn(async () => {});
    const evaluate = vi.fn(async (choice: { readonly variant: "a" | "b" | "c" }) => {
      if (choice.variant === "a") {
        return {
          poster: sharedPoster,
          check: decision({ pass: true, reason: "variant-a-ok" }),
        };
      }
      if (choice.variant === "b") {
        // Same poster bytes as "a", but MUST be rejected independently!
        return {
          poster: sharedPoster,
          check: decision({ pass: false, reason: "variant-b-failed-motion" }),
        };
      }
      return {
        poster: altPoster,
        check: decision({ pass: true, reason: "variant-c-ok" }),
      };
    });

    const report = await explore({
      id: "dedup-check",
      axes: { variant: ["a", "b", "c"] },
      budget: 3,
      savePoster,
      evaluate,
    });

    expect(evaluate).toHaveBeenCalledTimes(3);
    expect(savePoster).toHaveBeenCalledTimes(2);
    expect(report.count).toBe(3);
    expect(report.uniquePosters).toBe(2);
    expect(report.eligible).toBe(2);
    expect(report.rejected).toBe(1);
    expect(report.incomplete).toBe(0);

    const rowA = report.rows.find((r) => r.choice.variant === "a")!;
    const rowB = report.rows.find((r) => r.choice.variant === "b")!;
    const rowC = report.rows.find((r) => r.choice.variant === "c")!;

    expect(rowA.fingerprint).toBe(rowB.fingerprint);
    expect(rowA.fingerprint).not.toBe(rowC.fingerprint);
    expect(rowA.status).toBe("eligible");
    expect(rowB.status).toBe("reject");
    expect(rowB.reason).toBe("variant-b-failed-motion");
  });

  it("marks missing observations and thrown evaluations as incomplete without aborting other candidates", async () => {
    const report = await explore({
      id: "incomplete-cases",
      axes: {
        caseId: ["zero", "short", "over", "negative", "throws", "valid"],
      },
      budget: 6,
      evaluate: async ({ caseId }) => {
        const poster = bytesOf(caseId);
        switch (caseId) {
          case "zero":
            return { poster, check: decision({ pass: true, observed: 0, planned: 0 }) };
          case "short":
            return { poster, check: decision({ pass: true, observed: 3, planned: 5 }) };
          case "over":
            return { poster, check: decision({ pass: true, observed: 6, planned: 5 }) };
          case "negative":
            return { poster, check: decision({ pass: true, observed: -1, planned: -1 }) };
          case "throws":
            throw new Error("renderer crashed");
          case "valid":
            return { poster, check: decision({ pass: true, observed: 5, planned: 5 }) };
        }
      },
    });

    expect(report.count).toBe(6);
    expect(report.eligible).toBe(1);
    expect(report.rejected).toBe(0);
    expect(report.incomplete).toBe(5);
    expect(report.uniquePosters).toBe(5);

    const byCase = Object.fromEntries(report.rows.map((row) => [row.choice.caseId, row]));
    expect(byCase.zero!.status).toBe("incomplete");
    expect(byCase.short!.status).toBe("incomplete");
    expect(byCase.over!.status).toBe("incomplete");
    expect(byCase.negative!.status).toBe("incomplete");
    expect(byCase.throws!.status).toBe("incomplete");
    expect(byCase.throws!.reason).toContain("renderer crashed");
    expect(byCase.throws!.fingerprint).toBeUndefined();
    expect(byCase.valid!.status).toBe("eligible");
  });

  it("does not mark a poster fingerprint as seen when savePoster throws", async () => {
    let attempts = 0;
    const sharedPoster = bytesOf("same-poster");
    const savePoster = vi.fn(async () => {
      attempts += 1;
      if (attempts === 1) {
        throw new Error("disk full");
      }
    });

    const report = await explore({
      id: "save-retry",
      axes: { step: [1, 2] },
      budget: 2,
      savePoster,
      evaluate: async () => ({
        poster: sharedPoster,
        check: decision({ pass: true }),
      }),
    });

    expect(savePoster).toHaveBeenCalledTimes(2);
    expect(report.incomplete).toBe(1);
    expect(report.eligible).toBe(1);
    expect(report.uniquePosters).toBe(1);
    expect(report.rows[0]!.status).toBe("incomplete");
    expect(report.rows[0]!.reason).toContain("disk full");
    expect(report.rows[1]!.status).toBe("eligible");
  });
});

describe("describeExploreAxes", () => {
  it("generates structured control descriptors for boolean, number, enum, and mixed axes", () => {
    const descriptors = describeExploreAxes({
      showGrid: [false, true],
      density: [1, 1.5, 2],
      palette: ["warm", "cool", "mono"],
      mode: ["auto", 0, false],
    });

    expect(descriptors).toEqual([
      { name: "showGrid", kind: "boolean", values: [false, true], defaultValue: false },
      { name: "density", kind: "number", values: [1, 1.5, 2], defaultValue: 1 },
      { name: "palette", kind: "enum", values: ["warm", "cool", "mono"], defaultValue: "warm" },
      { name: "mode", kind: "enum", values: ["auto", 0, false], defaultValue: "auto" },
    ]);
  });

  it("returns an empty array for empty axes and validates invalid axes", () => {
    expect(describeExploreAxes({})).toEqual([]);
    expect(() => describeExploreAxes({ empty: [] })).toThrow(/invalid axis/);
    expect(() => describeExploreAxes({ badNum: [1, Number.NaN] })).toThrow(/invalid axis/);
    expect(() => describeExploreAxes({ dup: ["x", "x"] })).toThrow(/invalid axis/);
  });
});
