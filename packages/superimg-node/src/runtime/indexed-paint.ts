import type { RawRgbaFrame } from "@superimg/encode";
import { pixelFrameSnapshot } from "@superimg/stdlib/pixel";
import { isMediaElement, type MediaElement } from "@superimg/types";

const baseKeys = ["id", "entity", "sourceRef", "semantic", "width", "height"];
const frameKeys = new Set(baseKeys);
const layerKeys = new Set([...baseKeys, "src", "pixelArt", "fit", "alt"]);

function collectIndexedInputs(tree: MediaElement, width: number, height: number): Buffer[] | undefined {
  if (tree.type === "Frame" && (
    tree.props.width !== width || tree.props.height !== height ||
    Object.keys(tree.props).some(key => !frameKeys.has(key))
  )) return;
  const layers = tree.type === "Frame" ? tree.children : [tree];
  const inputs: Buffer[] = [];
  let scale: number | undefined;
  for (const node of layers) {
    if (!isMediaElement(node) || node.type !== "Image" || node.children.length) return;
    const props = node.props;
    const snap = pixelFrameSnapshot(node);
    if (!snap || props.width !== width || props.height !== height || props.fit !== "fill" ||
        props.pixelArt !== true || typeof props.src !== "string" || !props.src.startsWith("data:image/png;base64,") ||
        Object.keys(props).some(key => !layerKeys.has(key))) return;
    if (scale !== undefined && scale !== snap.scale) return;
    scale = snap.scale;
    for (let i = 3; i < snap.palette.length; i += 4) {
      if (snap.palette[i] !== 0 && snap.palette[i] !== 255) return;
    }
    const input = Buffer.from(props.src.slice(props.src.indexOf(",") + 1), "base64");
    if (input.length < 24 || input.readUInt32BE(16) * scale !== width || input.readUInt32BE(20) * scale !== height) return;
    inputs.push(input);
  }
  return inputs.length ? inputs : undefined;
}

async function compositeIndexedSharp(inputs: Buffer[], width: number, height: number) {
  const sharp = (await import("sharp")).default;
  let image = sharp(inputs[0]!);
  if (inputs.length > 1) {
    const { data, info } = await image.composite(inputs.slice(1).map(input => ({ input })))
      .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    image = sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } });
  }
  return image.resize(width, height, { kernel: "nearest", fit: "fill" });
}

/**
 * A full-frame stack on one indexed grid can be composited at logical size and
 * scaled once. Read the actual portable PNGs, never mutable inspection bytes.
 * Defer paint effects, fractional alpha and mixed grids to the normal renderer.
 */
export async function paintIndexedLayers(
  tree: MediaElement, width: number, height: number,
): Promise<Uint8Array | undefined> {
  const inputs = collectIndexedInputs(tree, width, height);
  if (!inputs) return;
  const image = await compositeIndexedSharp(inputs, width, height);
  return image.png({ compressionLevel: 1 }).toBuffer();
}

/** Composite indexed pixel layers directly to tightly packed straight RGBA8 for video export. */
export async function paintIndexedLayersRgba(
  tree: MediaElement, width: number, height: number,
): Promise<RawRgbaFrame | undefined> {
  const inputs = collectIndexedInputs(tree, width, height);
  if (!inputs) return;
  const image = await compositeIndexedSharp(inputs, width, height);
  const data = await image.ensureAlpha().raw({ depth: "uchar" }).toBuffer();
  return { kind: "rgba", data, width, height };
}
