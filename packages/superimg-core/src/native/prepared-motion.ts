import { isDeepStrictEqual } from "node:util";
import type { DisplayListFrame } from "@superimg/stdlib/tree";
import { evaluatePreparedExpression as evaluate } from "./prepared-expression.js";
import type { prepareTree, PreparedTreeNode } from "./prepared-tree.js";

type Expr = (number | string)[];
type Flow = ReturnType<typeof prepareTree>;
type Sample = {
  flow: Flow | undefined;
  display: DisplayListFrame;
  values: Record<string, number>;
  frame: number;
};
export type MotionSource = { expr: Expr } | { track: number[] };

export type LayoutBinding = { path: number[]; field: string } & MotionSource;

// A track must cover every tick and agree across every probe for that tick.
export function clockTrack(samples: Sample[], values: unknown[], frames: number) {
  const track: number[] = [];
  for (const [i, sample] of samples.entries()) {
    const n = values[i];
    if (
      typeof n !== "number" ||
      !Number.isFinite(n) ||
      sample.frame > track.length ||
      (sample.frame < track.length && track[sample.frame] !== n)
    )
      return;
    track[sample.frame] = n;
  }
  if (track.length === frames) return track;
}

// A bound constraint is evaluated before measuring children. Descendant boxes and
// line counts are outputs of that measurement and cannot be fixed SIDL offsets.
export function prepareMotion(samples: Sample[], signals: Expr[], frames: number, allowTrack: boolean) {
  const first = samples[0]!;
  const bindings: LayoutBinding[] = [];
  const columns = signals.map((expr) => samples.map((s) => evaluate(expr, s.values)));
  function visit(nodes: PreparedTreeNode[], path: number[]) {
    const base = nodes[0]!;
    const fail = (field: string) =>
      new Error("Unsupported animated layout change: " + (base.id ?? path.join(".")) + "." + field);
    if (nodes.some((n) => n.children.length !== base.children.length)) throw fail("children");
    function compare(objects: object[], prefix = "") {
      const rows = objects as Record<string, unknown>[];
      const keys = Object.keys(rows[0]!);
      if (rows.some((row) => Object.keys(row).length !== keys.length)) throw fail("properties");
      for (const key of keys) {
        if (!prefix && key === "children") continue;
        const field = prefix + key;
        const values = rows.map((row) => row[key]);
        const value = values[0];
        if (values.every((v) => v === value)) continue;
        if ((field === "pad" || field === "motion") && values.every((v) => v && typeof v === "object")) {
          compare(values as object[], field + ".");
          continue;
        }
        if (field === "columns" || field === "clipRadius" || !values.every((v) => typeof v === "number"))
          throw fail(field);
        const matches = signals.filter((_, i) => columns[i]!.every((n, j) => n === values[j]));
        if (matches.length === 1) {
          bindings.push({ path, field, expr: matches[0]! });
          continue;
        }
        // Preserve director easing exactly as one scalar per clock tick. Never
        // infer a clock curve from input- or transition-dependent samples.
        const track = allowTrack && clockTrack(samples, values, frames);
        if (!track) throw fail(field);
        bindings.push({ path, field, track });
      }
    }
    compare(nodes);
    base.children.forEach((_, i) =>
      visit(
        nodes.map((n) => n.children[i]!),
        [...path, i],
      ),
    );
  }
  visit(
    samples.map((s) => s.flow!.root),
    [],
  );
  for (const sample of samples) {
    if (!isDeepStrictEqual(first.flow!.defaults, sample.flow!.defaults))
      throw new Error("Changing authored text at frame " + sample.frame);
    const ops = sample.display.ops.map((op, i) => {
      const initial = first.display.ops[i];
      if (!initial || initial.id !== op.id || initial.kind !== op.kind)
        throw new Error("Changing layout op at frame " + sample.frame);
      // Matrix presence can change at identity. Rust emits it after layout.
      const { matrix: _matrix, ...paint } = op;
      if (initial.clips) paint.clips = initial.clips;
      if (op.kind === "text" && initial.kind === "text") {
        if (
          op.fontSize !== initial.fontSize ||
          op.lineHeight !== initial.lineHeight ||
          op.letterSpacing !== initial.letterSpacing ||
          op.fontWeight !== initial.fontWeight
        )
          throw new Error("Animated typography is unsupported: " + op.id);
        return { ...paint, bounds: initial.bounds, lines: initial.lines };
      }
      return { ...paint, bounds: initial.bounds };
    });
    sample.display = { ...sample.display, ops };
  }
  return bindings;
}
