import { open } from "node:fs/promises";

/** Open once and read only the receipt's bounded length, including a growth check. */
export async function readBoundedReviewFile(
  path: string,
  expected: number | { limit: number },
  signal?: AbortSignal,
): Promise<Uint8Array> {
  signal?.throwIfAborted();
  const limit = typeof expected === "number" ? expected : expected.limit;
  if (!Number.isSafeInteger(limit) || limit < 0 || limit > 512 * 1024 * 1024)
    throw Object.assign(new Error("Review file exceeds 512 MiB"), { code: "REVIEW_DECODE_LIMIT" });
  const file = await open(path, "r");
  try {
    const expectedLength = (await file.stat()).size;
    if (expectedLength > limit || (typeof expected === "number" && expectedLength !== expected))
      throw Object.assign(new Error("Review file length changed"), { code: "REVIEW_MOVIE_STALE" });
    const bytes = new Uint8Array(expectedLength);
    let position = 0;
    while (position < expectedLength) {
      signal?.throwIfAborted();
      const { bytesRead } = await file.read(
        bytes,
        position,
        Math.min(64 * 1024, expectedLength - position),
        position,
      );
      if (!bytesRead)
        throw Object.assign(new Error("Review file was truncated"), { code: "REVIEW_MOVIE_STALE" });
      position += bytesRead;
    }
    if ((await file.read(new Uint8Array(1), 0, 1, expectedLength)).bytesRead)
      throw Object.assign(new Error("Review file grew"), { code: "REVIEW_MOVIE_STALE" });
    signal?.throwIfAborted();
    return bytes;
  } finally {
    await file.close();
  }
}
