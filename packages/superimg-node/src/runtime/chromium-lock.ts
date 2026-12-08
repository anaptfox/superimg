//! Cross-process Chromium render-slot semaphore using atomic lockfiles under `.superimg/locks/`.
//! Prevents concurrent `superimg export` processes from thrashing GPU Chromium instances.

import { mkdirSync, openSync, closeSync, readFileSync, unlinkSync, writeSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

export interface ChromiumSlotOptions {
  /** Maximum concurrent Chromium exports for this project (default: SUPERIMG_MAX_BROWSERS or 1). */
  readonly maxSlots?: number;
  /** Polling interval while waiting for a free slot in milliseconds (default: 150). */
  readonly pollMs?: number;
  /** Ephemeral state directory relative to projectRoot holding `locks/` (default: `".superimg"`). */
  readonly stateDir?: string;
  /** Optional abort signal to cancel waiting. */
  readonly signal?: AbortSignal;
  /** Optional callback invoked once when waiting begins on a busy slot. */
  readonly onWait?: (info: { readonly heldByPids: readonly number[]; readonly maxSlots: number }) => void;
  /** Max lock age in ms before a lock with an uncheckable PID is considered stale (default: 60 min). */
  readonly staleMs?: number;
}

export interface ChromiumSlotLease {
  readonly slot: number;
  readonly lockPath: string;
  release(): void;
}

interface LockPayload {
  pid: number;
  createdAt: number;
}

function parseMaxSlots(explicit?: number): number {
  if (explicit !== undefined && Number.isInteger(explicit) && explicit > 0) return explicit;
  const raw = process.env.SUPERIMG_MAX_BROWSERS;
  if (raw) {
    const parsed = Number.parseInt(raw, 10);
    if (Number.isInteger(parsed) && parsed > 0) return Math.min(parsed, 16);
  }
  return 1;
}

function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    // EPERM means the process exists but belongs to another user.
    return code === "EPERM";
  }
}

function readLockPayload(lockPath: string): LockPayload | null {
  try {
    const parsed = JSON.parse(readFileSync(lockPath, "utf8")) as Partial<LockPayload>;
    if (typeof parsed.pid === "number" && Number.isInteger(parsed.pid) && parsed.pid > 0 && typeof parsed.createdAt === "number") {
      return { pid: parsed.pid, createdAt: parsed.createdAt };
    }
    return null;
  } catch {
    return null;
  }
}

function staleLock(path: string, payload: LockPayload | null, staleMs: number): boolean {
  if (payload) return !isPidAlive(payload.pid);
  const stat = statSync(path, { throwIfNoEntry: false });
  return stat !== undefined && Date.now() - stat.mtimeMs >= staleMs;
}

async function reclaimSlot(locksDir: string, path: string, staleMs: number): Promise<void> {
  // Serialize reclaimers across processes. Otherwise two waiters can both
  // observe a dead PID and the second can unlink the first waiter's new lease.
  // SQLite releases this short write transaction even if a waiter crashes.
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(join(locksDir, "recovery.sqlite"));
  try {
    db.exec("PRAGMA busy_timeout=1000; BEGIN IMMEDIATE");
    if (staleLock(path, readLockPayload(path), staleMs)) unlinkSync(path);
    db.exec("COMMIT");
  } finally {
    db.close();
  }
}

async function tryAcquireSlot(locksDir: string, slot: number, staleMs: number): Promise<{ lease?: ChromiumSlotLease; holderPid?: number }> {
  const lockPath = join(locksDir, `chromium-slot-${slot}.lock`);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(lockPath, "wx", 0o600);
      try {
        writeSync(fd, JSON.stringify({ pid: process.pid, createdAt: Date.now() }));
      } finally {
        closeSync(fd);
      }
      let released = false;
      const release = (): void => {
        if (released) return;
        released = true;
        process.removeListener("exit", release);
        try {
          const current = readLockPayload(lockPath);
          if (current?.pid === process.pid) {
            unlinkSync(lockPath);
          }
        } catch {
          // Already removed.
        }
      };
      process.once("exit", release);
      return { lease: Object.freeze({ slot, lockPath, release }) };
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "EEXIST") throw error;
      const existing = readLockPayload(lockPath);
      if (staleLock(lockPath, existing, staleMs)) {
        await reclaimSlot(locksDir, lockPath, staleMs);
        continue;
      }
      return { ...(existing ? { holderPid: existing.pid } : {}) };
    }
  }
  return {};
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolvePromise, rejectPromise) => {
    if (signal?.aborted) {
      rejectPromise(signal.reason ?? new Error("Aborted while waiting for Chromium render slot"));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      rejectPromise(signal?.reason ?? new Error("Aborted while waiting for Chromium render slot"));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolvePromise();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Acquire one cross-process Chromium render slot under `<projectRoot>/.superimg/locks/`.
 * Waits cleanly if another export process holds all slots; automatically reaps stale PIDs.
 */
export async function acquireChromiumSlot(
  projectRoot: string,
  options: ChromiumSlotOptions = {},
): Promise<ChromiumSlotLease> {
  const maxSlots = parseMaxSlots(options.maxSlots);
  const pollMs = Math.max(25, options.pollMs ?? 150);
  const staleMs = options.staleMs ?? 60 * 60 * 1000;
  const stateDir = options.stateDir?.trim() || ".superimg";
  const locksDir = join(resolve(projectRoot), stateDir, "locks");
  mkdirSync(locksDir, { recursive: true });

  let notifiedWait = false;
  while (true) {
    options.signal?.throwIfAborted();
    const heldByPids: number[] = [];
    for (let slot = 0; slot < maxSlots; slot++) {
      const result = await tryAcquireSlot(locksDir, slot, staleMs);
      if (result.lease) return result.lease;
      if (result.holderPid !== undefined) heldByPids.push(result.holderPid);
    }
    if (!notifiedWait) {
      notifiedWait = true;
      options.onWait?.({ heldByPids, maxSlots });
    }
    await delay(pollMs, options.signal);
  }
}
