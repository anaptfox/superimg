import { expect, it } from "vitest";
import { checkKernelContracts } from "../../../scripts/check-kernel-contracts.mjs";

it("checks measured kernel behavior, source attribution and package boundaries", async () => {
  const report = await checkKernelContracts();
  expect(report).toMatchObject({
    passed: true,
    guards: { agentsMdWithinBudget: true, zeroUpwardCoupling: true },
    tasks: [
      { task: "layout", sampleCount: 6, passed: true },
      { task: "media-library", describedPartCount: 2, criticCaughtEmpty: true, passed: true },
      { task: "callout-revision", changedSamples: 5, passed: true },
    ],
  });
});
