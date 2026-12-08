import { mkdtempSync, mkdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { acquireChromiumSlot } from "./chromium-lock.js";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("acquireChromiumSlot", () => {
  it("serializes concurrent waiters when maxSlots is 1 and releases cleanly", async () => {
    const root = mkdtempSync(join(tmpdir(), "superimg-chromium-lock-"));
    roots.push(root);

    const first = await acquireChromiumSlot(root, { maxSlots: 1, pollMs: 25 });
    expect(first.slot).toBe(0);

    let waited = false;
    const secondPromise = acquireChromiumSlot(root, {
      maxSlots: 1,
      pollMs: 25,
      onWait: (info) => {
        waited = true;
        expect(info.maxSlots).toBe(1);
        expect(info.heldByPids).toContain(process.pid);
      },
    });

    await new Promise((r) => setTimeout(r, 60));
    expect(waited).toBe(true);
    first.release();

    const second = await secondPromise;
    expect(second.slot).toBe(0);
    second.release();
  });

  it("reaps stale locks left behind by dead PIDs", async () => {
    const root = mkdtempSync(join(tmpdir(), "superimg-chromium-lock-stale-"));
    roots.push(root);
    const locksDir = join(root, ".superimg", "locks");
    mkdirSync(locksDir, { recursive: true });
    writeFileSync(
      join(locksDir, "chromium-slot-0.lock"),
      JSON.stringify({ pid: 99999999, createdAt: Date.now() }),
    );

    const lease = await acquireChromiumSlot(root, { maxSlots: 1, pollMs: 25 });
    expect(lease.slot).toBe(0);
    lease.release();
  });

  it("retains long-running owners and recovers an aged malformed lock", async () => {
    const root = mkdtempSync(join(tmpdir(), "superimg-chromium-lock-age-"));
    roots.push(root);
    const locksDir = join(root, ".superimg", "locks");
    mkdirSync(locksDir, { recursive: true });
    const path = join(locksDir, "chromium-slot-0.lock");
    writeFileSync(path, JSON.stringify({ pid: process.pid, createdAt: 1 }));
    const controller = new AbortController();
    await expect(acquireChromiumSlot(root, {
      staleMs: 1000,
      signal: controller.signal,
      onWait: () => controller.abort(new Error("busy")),
    })).rejects.toThrow("busy");
    writeFileSync(path, "{");
    utimesSync(path, 1, 1);
    const lease = await acquireChromiumSlot(root, { staleMs: 1000 });
    expect(lease.slot).toBe(0);
    lease.release();
  });

  it("supports multiple concurrent slots when maxSlots > 1", async () => {
    const root = mkdtempSync(join(tmpdir(), "superimg-chromium-lock-multi-"));
    roots.push(root);

    const a = await acquireChromiumSlot(root, { maxSlots: 2 });
    const b = await acquireChromiumSlot(root, { maxSlots: 2 });
    expect(a.slot).toBe(0);
    expect(b.slot).toBe(1);
    a.release();
    b.release();
  });
});
