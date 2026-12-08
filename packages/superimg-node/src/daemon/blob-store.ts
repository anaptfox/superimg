//! Content-addressed SHA-256 BlobStore with HTTP Range streaming.
//! Avoids base64 memory bloat across CLI, MCP, Float, and Desktop clients.

import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, openSync, readFileSync, readSync, closeSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

export interface StoredBlob {
  readonly sha256: string;
  readonly bytes: number;
  readonly mimeType: string;
  readonly path: string;
  readonly url: string;
  readonly createdAt: string;
}

export interface BlobStore {
  readonly rootDir: string;
  put(bytes: Uint8Array | string, mimeType: string): StoredBlob;
  stat(sha256: string): StoredBlob | null;
  get(sha256: string): { readonly meta: StoredBlob; readonly bytes: Uint8Array } | null;
  readRange(sha256: string, start: number, endInclusive: number): Uint8Array | null;
  handleRequest(request: Request, sha256: string): Response;
}

const SHA256_RE = /^[a-f0-9]{64}$/;

export function createBlobStore(rootDir: string): BlobStore {
  const root = resolve(rootDir);

  function blobPaths(sha256: string): { dir: string; dataPath: string; metaPath: string } {
    if (!SHA256_RE.test(sha256)) {
      throw new TypeError(`Invalid blob sha256: ${sha256}`);
    }
    const dir = join(root, sha256.slice(0, 2));
    return {
      dir,
      dataPath: join(dir, sha256),
      metaPath: join(dir, `${sha256}.meta.json`),
    };
  }

  function readMeta(sha256: string): StoredBlob | null {
    if (!SHA256_RE.test(sha256)) return null;
    const { dataPath, metaPath } = blobPaths(sha256);
    if (!existsSync(dataPath)) return null;
    if (existsSync(metaPath)) {
      try {
        const parsed = JSON.parse(readFileSync(metaPath, "utf8")) as StoredBlob;
        return { ...parsed, path: dataPath, url: `/blobs/${sha256}` };
      } catch {
        // Fall through to stat-based fallback.
      }
    }
    const st = statSync(dataPath);
    return {
      sha256,
      bytes: st.size,
      mimeType: "application/octet-stream",
      path: dataPath,
      url: `/blobs/${sha256}`,
      createdAt: st.mtime.toISOString(),
    };
  }

  function put(input: Uint8Array | string, mimeType: string): StoredBlob {
    const bytes = typeof input === "string" ? Buffer.from(input, "utf8") : input;
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const existing = readMeta(sha256);
    if (existing) return existing;

    const { dir, dataPath, metaPath } = blobPaths(sha256);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const createdAt = new Date().toISOString();
    const record: StoredBlob = {
      sha256,
      bytes: bytes.byteLength,
      mimeType,
      path: dataPath,
      url: `/blobs/${sha256}`,
      createdAt,
    };

    const token = randomUUID();
    const tmpData = join(dir, `.blob-${token}.tmp`);
    const tmpMeta = join(dir, `.meta-${token}.tmp`);
    try {
      writeFileSync(tmpData, bytes, { mode: 0o600 });
      writeFileSync(tmpMeta, JSON.stringify(record) + "\n", { mode: 0o600 });
      renameSync(tmpData, dataPath);
      renameSync(tmpMeta, metaPath);
    } finally {
      rmSync(tmpData, { force: true });
      rmSync(tmpMeta, { force: true });
    }
    return record;
  }

  function get(sha256: string): { readonly meta: StoredBlob; readonly bytes: Uint8Array } | null {
    const meta = readMeta(sha256);
    if (!meta) return null;
    return { meta, bytes: new Uint8Array(readFileSync(meta.path)) };
  }

  function readRange(sha256: string, start: number, endInclusive: number): Uint8Array | null {
    const meta = readMeta(sha256);
    if (!meta) return null;
    const clampedStart = Math.max(0, Math.min(meta.bytes - 1, start));
    const clampedEnd = Math.max(clampedStart, Math.min(meta.bytes - 1, endInclusive));
    const length = clampedEnd - clampedStart + 1;
    const buf = Buffer.allocUnsafe(length);
    const fd = openSync(meta.path, "r");
    try {
      const read = readSync(fd, buf, 0, length, clampedStart);
      return new Uint8Array(buf.subarray(0, read));
    } finally {
      closeSync(fd);
    }
  }

  function handleRequest(request: Request, sha256: string): Response {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method Not Allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
    }
    const meta = readMeta(sha256);
    if (!meta) {
      return Response.json({ ok: false, error: "blob_not_found", sha256 }, { status: 404 });
    }

    const baseHeaders: Record<string, string> = {
      "Content-Type": meta.mimeType,
      "Accept-Ranges": "bytes",
      ETag: `"${meta.sha256}"`,
      "Cache-Control": "private, max-age=31536000, immutable",
    };

    const rangeHeader = request.headers.get("range");
    if (rangeHeader && meta.bytes > 0) {
      const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
      if (!match) {
        return new Response("Range Not Satisfiable", {
          status: 416,
          headers: { ...baseHeaders, "Content-Range": `bytes */${meta.bytes}` },
        });
      }
      const [, rawStart, rawEnd] = match;
      let start: number;
      let end: number;
      if (rawStart === "" && rawEnd !== "") {
        const suffix = Number(rawEnd);
        start = Math.max(0, meta.bytes - suffix);
        end = meta.bytes - 1;
      } else {
        start = Number(rawStart || "0");
        end = rawEnd ? Math.min(meta.bytes - 1, Number(rawEnd)) : meta.bytes - 1;
      }
      if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= meta.bytes) {
        return new Response("Range Not Satisfiable", {
          status: 416,
          headers: { ...baseHeaders, "Content-Range": `bytes */${meta.bytes}` },
        });
      }
      const slice = request.method === "HEAD" ? null : readRange(sha256, start, end);
      return new Response(slice ? Buffer.from(slice) : null, {
        status: 206,
        headers: {
          ...baseHeaders,
          "Content-Length": String(end - start + 1),
          "Content-Range": `bytes ${start}-${end}/${meta.bytes}`,
        },
      });
    }

    const body = request.method === "HEAD" ? null : readFileSync(meta.path);
    return new Response(body, {
      status: 200,
      headers: {
        ...baseHeaders,
        "Content-Length": String(meta.bytes),
      },
    });
  }

  return {
    rootDir: root,
    put,
    stat: readMeta,
    get,
    readRange,
    handleRequest,
  };
}
