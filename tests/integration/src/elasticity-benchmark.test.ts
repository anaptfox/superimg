import { describe, expect, it } from "vitest";
import { runElasticityBenchmark } from "../../../scripts/run-elasticity-benchmark.mjs";

describe("Intelligence Elasticity A/B/C Benchmark Gate", () => {
  it("empirically verifies positive V(L, m) for the 7-primitive kernel across closed, emergent Media-Lib, and SpatialPin revision tasks", async () => {
    const report = await runElasticityBenchmark();

    expect(report.passed).toBe(true);
    expect(report.scores.armC).toBeGreaterThanOrEqual(0.95);
    expect(report.scores.armC).toBeGreaterThan(report.scores.armA);
    expect(report.scores.armC).toBeGreaterThan(report.scores.armB);
    expect(report.scores.valueOfLanguage).toBeGreaterThan(0);

    expect(report.guards.agentsMdWithinBudget).toBe(true);
    expect(report.guards.zeroUpwardCoupling).toBe(true);
  });
});
