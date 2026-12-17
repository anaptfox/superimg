import { expect, it } from "vitest";
import { doctor, setup } from "./doctor.js";
import { nodeEncoderAvailability } from "./runtime/adapter.js";
it("initializes native rendering without an installer", async () => {
  expect(await setup()).toEqual(await doctor());
  expect(await doctor()).toEqual({ ok: true, renderer: "native", encoders: nodeEncoderAvailability() });
});
it("honors pre-cancelled setup", async () => {
  await expect(setup({ signal: AbortSignal.abort() })).rejects.toThrow();
});
