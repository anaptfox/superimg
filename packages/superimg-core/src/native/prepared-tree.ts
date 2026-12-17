import {
  resolveDisplayPaint,
  isMediaElement,
  type DisplayListFrame,
  type MediaElement,
} from "@superimg/stdlib/tree";

type Geometry = Record<string, number | string | Record<string, number>>;
export interface PreparedTreeNode {
  type: "Frame" | "Stack" | "Text" | "Spacer";
  id?: string;
  children: PreparedTreeNode[];
  motion?: { x: number; y: number; scale: number; rotate: number };
  clipRadius?: number;
}

function geometry({ type, props }: MediaElement): Geometry {
  const out: Geometry = {};
  function numeric(key: string) {
    const value = props[key];
    if (value === undefined) return;
    if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`Invalid ${type}.${key}`);
    out[key] = value;
  }
  function choice(key: string, options: string[]) {
    const value = props[key];
    if (value === undefined) return;
    if (typeof value !== "string" || !options.includes(value)) throw new Error(`Invalid ${type}.${key}`);
    out[key] = value;
  }
  if (type === "Text") {
    choice("align", ["left", "center", "right"]);
    numeric("maxWidth");
    return out;
  }
  for (const dim of ["width", "height"]) {
    if (props[dim] === "fill") out[dim] = "fill";
    else numeric(dim);
  }
  if (type === "Spacer") return out;
  numeric("aspectRatio");
  if (typeof props.pad === "object" && props.pad !== null && !Array.isArray(props.pad)) {
    const pad: Record<string, number> = {};
    for (const [key, value] of Object.entries(props.pad)) {
      if (value === undefined) continue;
      if (!["top", "left", "bottom", "right", "x", "y"].includes(key) || !Number.isFinite(value))
        throw new Error(`Invalid ${type}.pad.${key}`);
      pad[key] = value;
    }
    out.pad = pad;
  } else numeric("pad");
  if (type === "Stack") {
    numeric("gap");
    numeric("columns");
    choice("direction", ["row", "column"]);
    choice("align", ["start", "center", "end", "stretch"]);
    choice("justify", ["start", "center", "end", "space-between"]);
  } else {
    numeric("x");
    numeric("y");
  }
  return out;
}

/** Preserve authored constraints before lowering replaces them with resolved pixel bounds. */
export function prepareTree(tree: unknown, frame: DisplayListFrame, text: Record<string, string>) {
  if (frame.anchors.length) throw new Error("Anchors cannot follow prepared reflow");
  let transforms = false;
  const ids = new Map<string, PreparedTreeNode["type"]>();
  const defaults: Record<string, string> = Object.create(null);
  function visit(value: unknown): PreparedTreeNode {
    if (!isMediaElement(value)) throw new Error("Expected a layout primitive");
    const { type, children, props } = value;
    if (type !== "Frame" && type !== "Stack" && type !== "Spacer" && type !== "Text")
      throw new Error("Unsupported prepared layout primitive: " + type);
    if (props.transform || props.clip) throw new Error("Unsupported transform or clip on " + type);

    const name = props["data-si-part"] || props.id;
    if (name !== undefined && (typeof name !== "string" || !name.trim() || ids.has(name.trim())))
      throw new Error("Expected a unique prepared layout ID on " + type);
    const id = typeof name === "string" ? name.trim() : undefined;
    if (!id && (props.fill || props.background || props.gradient || props.border))
      throw new Error("Painted layout containers require explicit IDs");
    if (id) ids.set(id, type);
    const node: PreparedTreeNode = { type, ...(id ? { id } : {}), ...geometry(value), children: [] };
    const { motion, clip, radius } = resolveDisplayPaint(value);
    if (motion || clip) {
      if (!id || type === "Spacer")
        throw new Error("Prepared transforms and clips require an explicit layout ID");
      transforms = true;
      if (motion) {
        const { x, y, scale, rotate } = motion;
        node.motion = { x, y, scale, rotate };
      }
      if (clip) node.clipRadius = Math.max(0, radius ?? 0);
    }
    if (type === "Text") {
      if (
        !id ||
        props.runs !== undefined ||
        props.reveal !== undefined ||
        children.some((child) => typeof child !== "number" && typeof child !== "string")
      )
        throw new Error("Prepared layout requires an ID and plain text children on Text");
      defaults[id] = children.join("");
    } else {
      node.children = children.map(visit);
    }
    return node;
  }

  const root = visit(tree);
  const rendered = new Set<string>();
  for (const op of frame.ops) {
    const type = ids.get(op.id);
    if (
      rendered.has(op.id) ||
      !(
        (op.kind === "text" && type === "Text") ||
        (op.kind === "rect" && (type === "Frame" || type === "Stack"))
      )
    )
      throw new Error("Expected a stable layout ID for rendered op " + op.id);
    if (op.kind === "rect" && op.borderBox) throw new Error("Unsupported prepared geometry on " + op.id);
    rendered.add(op.id);
  }
  for (const id of Object.keys(defaults)) {
    if (!rendered.has(id)) throw new Error("Missing rendered text for " + id);
  }
  for (const [key, id] of Object.entries(text)) {
    if (!key || !Object.hasOwn(defaults, id)) throw new Error("Unknown layout text target: " + id);
  }
  return { root, defaults, transforms };
}
