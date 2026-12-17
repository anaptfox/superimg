import { prepareTree } from "./prepared-tree.js";
import { isDeepStrictEqual } from "node:util";
import {
  encodeDisplayListBinary,
  indexDisplayListBinary,
  type DisplayListFrame,
} from "@superimg/stdlib/tree";

type TextOp = Extract<DisplayListFrame["ops"][number], { kind: "text" }>;

function plain(frame: DisplayListFrame, id: string): TextOp {
  const op = frame.ops.find((op) => op.id === id);
  if (!op || op.kind !== "text" || op.lines.some((line) => line.runs?.length))
    throw new Error("Expected plain text: " + id);
  return op;
}

// Verify the data path and recover the wrapping constraint from layout itself.
// A long unbroken token saturates a fixed text box without adding lines.
export function prepareText(
  base: DisplayListFrame,
  text: Record<string, string>,
  probe: (data: Record<string, string>) => DisplayListFrame,
  fontIndex: (op: TextOp) => number | undefined,
  tree?: unknown,
  fit?: "contain" | "cover",
) {
  const indexed = tree ? { ...base, ops: base.ops.map(({ matrix: _matrix, ...op }) => op) } : base;
  const { body, refs, boxes, text: spans } = indexDisplayListBinary(indexed);
  const flow = tree ? prepareTree(tree, base, text) : undefined;
  const fieldData = (op: TextOp) => ({
    size: op.fontSize,
    spacing: op.letterSpacing ?? 0,
    lineHeight: op.fontSize * op.lineHeight,
    align: op.align,
    font: fontIndex(op),
  });
  if (flow) {
    if (new Set(Object.values(text)).size !== Object.keys(text).length)
      throw new Error("Duplicate prepared text target");
    const fields = spans.map((span) => {
      const op = plain(base, span.id);
      const key = Object.keys(text).find((k) => text[k] === span.id);
      if (key) {
        const changed = probe({ [key]: "probe" });
        if (
          plain(changed, span.id)
            .lines.map((l) => l.text)
            .join(" ") !== "probe"
        )
          throw new Error("Indirect text binding: " + key);
      }
      return {
        ...span,
        ...fieldData(op),
        key: key ?? "",
        initial: flow.defaults[span.id],
        maxWidth: base.width,
        baseline: op.lines[0]!.baselineY - op.bounds.y,
        shifts: [] as number[],
      };
    });
    return { body, refs, fields, root: flow.root, boxes, ...(flow.transforms ? { transforms: true } : {}) };
  }
  const fields = Object.entries(text)
    .map(([key, id]) => {
      const op = plain(base, id);
      const span = spans.find((s) => s.id === id)!;
      const wide = "W".repeat(1024);
      let shifts: number[] | undefined;
      const sample = (value: string) => {
        const frame = probe({ [key]: value });
        const target = plain(frame, id);
        const normalized = {
          ...frame,
          ops: frame.ops.map((item) =>
            item.id === id ? { ...item, bounds: op.bounds, lines: op.lines } : item,
          ),
        };
        const delta = target.bounds.height - op.bounds.height;
        if (delta !== 0) {
          const expected = structuredClone(base);
          const marked = structuredClone(base);
          const sentinel = 9123456.789123;
          let count = 0;
          for (const [i, item] of expected.ops.entries()) {
            if (item.id === id || normalized.ops[i]?.bounds.y === item.bounds.y) continue;
            const marker = marked.ops[i]!;
            const move = (y: number) => Math.round((y + delta) * 10000) / 10000;
            item.bounds.y = move(item.bounds.y);
            marker.bounds.y = sentinel;
            count++;
            if (item.kind === "text" && marker.kind === "text") {
              for (const [j, line] of item.lines.entries()) {
                line.y = move(line.y);
                line.baselineY = move(line.baselineY);
                marker.lines[j]!.y = marker.lines[j]!.baselineY = sentinel;
                count += 2;
              }
            }
          }
          const keyBytes = Buffer.alloc(8);
          keyBytes.writeDoubleLE(sentinel);
          const bytes = Buffer.from(encodeDisplayListBinary(marked));
          const offsets: number[] = [];
          for (let at = bytes.indexOf(keyBytes); at !== -1; at = bytes.indexOf(keyBytes, at + 8))
            offsets.push(at - body);
          if (
            offsets.length !== count ||
            (shifts && !isDeepStrictEqual(shifts, offsets)) ||
            !isDeepStrictEqual(normalized, expected)
          )
            throw new Error("Unsupported dependent layout: " + key);
          shifts = offsets;
        }
        if (
          (!delta && !isDeepStrictEqual(normalized, base)) ||
          target.lines.map((l) => l.text).join(" ") !== value
        )
          throw new Error("Text input must affect only its own box: " + key);
        return target;
      };
      const short = sample("Q");
      const saturated = sample(wide);
      const maxWidth = saturated.bounds.width;
      if (!key || !maxWidth || maxWidth >= saturated.lines[0]!.width || short.bounds.y !== op.bounds.y)
        throw new Error("Cannot establish fixed text box: " + key);
      const wrapped = sample("Live text measured at runtime with a second line of words");
      const lineHeight = op.fontSize * op.lineHeight;
      if (Math.abs(wrapped.bounds.height - wrapped.lines.length * lineHeight) > 0.0001)
        throw new Error("Unsupported text line height: " + key);
      return {
        ...span,
        key,
        shifts: shifts ?? [],
        maxWidth,
        ...fieldData(op),
        baseline: short.lines[0]!.baselineY - short.bounds.y,
      };
    })
    .sort((a, b) => a.bounds - b.bounds);
  if (new Set(fields.map((f) => f.id)).size !== fields.length)
    throw new Error("Duplicate prepared text target");
  return { body, refs, fields, ...(fit ? { fit, boxes } : {}) };
}
