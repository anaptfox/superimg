//! Atomic sibling-temp + rename file helpers so viewers and editors never read partial outputs.

import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { copyFile, mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

let atomicCounter = 0;

export function siblingTempPath(destination: string, suffix = ".tmp"): string {
  atomicCounter = (atomicCounter + 1) >>> 0;
  return `${destination}.superimg-${process.pid}-${Date.now()}-${atomicCounter}${suffix}`;
}

/** Write `data` to a sibling temp file and atomically rename into `destination`. */
export async function writeFileAtomic(
  destination: string,
  data: string | Uint8Array,
): Promise<void> {
  await mkdir(dirname(destination), { recursive: true });
  const tempPath = siblingTempPath(destination);
  try {
    await writeFile(tempPath, data);
    await rename(tempPath, destination);
  } catch (error) {
    await rm(tempPath, { force: true }).catch(() => undefined);
    throw error;
  }
}

/** Synchronous sibling-temp + atomic rename write. */
export function writeFileAtomicSync(
  destination: string,
  data: string | Uint8Array,
): void {
  mkdirSync(dirname(destination), { recursive: true });
  const tempPath = siblingTempPath(destination);
  try {
    writeFileSync(tempPath, data);
    renameSync(tempPath, destination);
  } catch (error) {
    try {
      rmSync(tempPath, { force: true });
    } catch {
      // Best-effort cleanup after failure.
    }
    throw error;
  }
}

/** Copy `source` to a sibling temp file next to `destination` and atomically rename into place. */
export async function copyFileAtomic(source: string, destination: string): Promise<void> {
  await mkdir(dirname(destination), { recursive: true });
  const tempPath = siblingTempPath(destination);
  try {
    await copyFile(source, tempPath);
    await rename(tempPath, destination);
  } catch (error) {
    await rm(tempPath, { force: true }).catch(() => undefined);
    throw error;
  }
}
