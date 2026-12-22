import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { BusClient } from "@foxworth/boundary/bus";
import { expect, it, vi } from "vitest";
import { createCliMediaInteractionSession } from "./media-interactions.js";
import { startMediaReach } from "./media-reach.js";

// Set BOUNDARY_BIN to a Boundary CLI with the Unix socket bus.
const binary = process.env.BOUNDARY_BIN;
it.skipIf(!binary)("publishes, rebinds and withdraws a live CLI media surface", async () => {
  const dir = await mkdtemp(join(tmpdir(), "simg-bus-"));
  const socket = join(dir, "bus.sock");
  vi.stubEnv("BOUNDARY_BUS_SOCKET", socket);
  vi.stubEnv("SUPERIMG_ENABLE_REACH", "0");
  const bus = spawn(binary!, ["bus", "--socket", socket], { stdio: "ignore" });
  const exited = new Promise<void>((resolve) => bus.once("close", () => resolve()));
  let observer: BusClient | undefined;
  let session: ReturnType<typeof createCliMediaInteractionSession> | undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      bus.once("error", reject);
      bus.once("spawn", resolve);
    });
    observer = await vi.waitFor(() => BusClient.connect(socket));
    session = createCliMediaInteractionSession(dir);
    const handle = await startMediaReach(session.mount, {});
    expect(handle).toBeDefined();
    if (!handle) return;
    try {
      expect(await observer.list()).toEqual([handle.record]);
      const previous = handle.record.bindingDigest;
      expect(await handle.rebind(session.mount, "updated")).toMatchObject({ status: "rebound" });
      expect(handle.record.bindingDigest).not.toBe(previous);
      expect(await observer.list()).toEqual([handle.record]);
      const response = await fetch(handle.url + "/manifest");
      expect(await response.json()).toMatchObject({ bindingDigest: handle.record.bindingDigest });
    } finally {
      await handle.stop();
    }
    await handle.stop();
    await expect(handle.rebind(session.mount)).rejects.toThrow(/stopped/);
    expect(await observer.list()).toEqual([]);
    await expect(fetch(handle.url + "/manifest")).rejects.toThrow();
    vi.stubEnv("SUPERIMG_ENABLE_REACH", "1");
    const enabled = createCliMediaInteractionSession(dir);
    try {
      await vi.waitFor(async () => expect(await observer!.list()).toHaveLength(1));
    } finally {
      await enabled.dispose();
    }
    expect(await observer.list()).toEqual([]);
  } finally {
    observer?.close();
    bus.kill();
    vi.unstubAllEnvs();
    await exited;
    await rm(dir, { recursive: true, force: true });
    await session?.dispose();
  }
}, 15000);
