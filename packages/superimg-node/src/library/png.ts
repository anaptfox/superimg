//! Shared PNG & atomic-write helpers for still previews and review sheets.

import { encodeCompactPng } from "@superimg/playwright/sharp-still-encoder";

export {
  encodeIndexedPngIfSmallPalette,
  encodeCompactPng,
  optimizePngBuffer,
  isIndexedPng,
  writeFileAtomic,
  writeFileAtomicSync,
  copyFileAtomic,
  type IndexedPngOptions,
} from "@superimg/playwright/sharp-still-encoder";

/** Width and height from a PNG's header. */
export function pngSize(bytes: Uint8Array): { width: number; height: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

/** Scale a PNG down to `maxWidth`, keeping its shape. A narrower image is returned as is. */
export async function fitPngWidth(bytes: Uint8Array, maxWidth: number | undefined): Promise<Uint8Array> {
  if (maxWidth === undefined || pngSize(bytes).width <= maxWidth) return bytes;
  const { default: sharp } = await import("sharp");
  const { data, info } = await sharp(bytes)
    .resize({ width: maxWidth })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return new Uint8Array(await encodeCompactPng(data, info.width, info.height));
}
