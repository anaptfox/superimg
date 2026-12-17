import { expect, it, vi } from "vitest";

it("shares initialization across independently loaded wrappers and retries a failed load", async () => {
  const first = await import("../rendering/resvg-ensure-init.node.js");
  vi.resetModules();
  const second = await import("../rendering/resvg-ensure-init.node.js");
  expect(first.nodeEnsureInit).not.toBe(second.nodeEnsureInit);
  const failure = first.nodeEnsureInit(Promise.reject(new Error("load failed")));
  expect(second.nodeEnsureInit()).toBe(failure);
  await expect(failure).rejects.toThrow("load failed");
  const retry = second.nodeEnsureInit();
  expect(first.nodeEnsureInit()).toBe(retry);
  await retry;
  expect(first.nodeEnsureInit()).toBe(retry);
});
