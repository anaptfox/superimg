//! Loop seam comparison for temporal: "loop" templates (semantic + optional visual).

export {
  renderLoopBoundary,
  htmlStructuralFingerprint,
  pickSeamEndpoints,
  checkLoopSeamSamples as checkLoopSeam,
  checkLoopSeamVisual,
  DEFAULT_SEAM_VISUAL_MAE,
  type LoopSeamIssue,
  type SeamSample,
} from "@superimg/core";

/**
 * Mean absolute pixel difference (0–255) between two PNG buffers via sharp.
 * Returns null if images cannot be compared (size mismatch / decode error).
 */
export async function meanPixelDelta(
  pngA: Buffer | Uint8Array,
  pngB: Buffer | Uint8Array,
): Promise<{ mae: number; width: number; height: number } | null> {
  const sharp = (await import("sharp")).default;
  const [imgA, imgB] = await Promise.all([
    sharp(pngA).ensureAlpha().raw().toBuffer({ resolveWithObject: true }),
    sharp(pngB).ensureAlpha().raw().toBuffer({ resolveWithObject: true }),
  ]);
  if (
    imgA.info.width !== imgB.info.width ||
    imgA.info.height !== imgB.info.height ||
    imgA.info.channels !== imgB.info.channels
  ) {
    return null;
  }
  const a = imgA.data;
  const b = imgB.data;
  let sum = 0;
  const n = a.length;
  for (let i = 0; i < n; i++) {
    sum += Math.abs(a[i]! - b[i]!);
  }
  return {
    mae: sum / n,
    width: imgA.info.width,
    height: imgA.info.height,
  };
}
