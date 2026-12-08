import type { SemanticBounds, SemanticTreeNode, TreeCheckIssue } from "./tree.js";

const definitions = new Set([
  "defs", "mask", "clip", "clippath", "filter", "lineargradient", "radialgradient", "pattern",
]);
const drawings = new Set([
  "path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "image", "text",
]);
const tolerance = 0.5;

function tagOf(node: SemanticTreeNode): string {
  return node.tag.toLowerCase().replace(/^vector/, "");
}

function exceeds(box: SemanticBounds, limit: SemanticBounds): boolean {
  return box.x < limit.x - tolerance || box.y < limit.y - tolerance ||
    box.x + box.width > limit.x + limit.width + tolerance ||
    box.y + box.height > limit.y + limit.height + tolerance;
}

function intersects(a: SemanticBounds, b: SemanticBounds, minimum: number): boolean {
  return Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) >= minimum &&
    Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) >= minimum;
}

export function scanVectorDrawingIssues(
  nodes: readonly SemanticTreeNode[],
  loc: { frame: number; progress: number; width: number; height: number },
): TreeCheckIssue[] {
  const { width, height, frame, progress } = loc;
  const sample = { frame, progress };
  const canvas = { x: 0, y: 0, width, height };
  const issues: TreeCheckIssue[] = [];
  const ancestry = new Map<string, { definition: boolean; viewports: readonly SemanticBounds[] }>();
  const labels: { box: SemanticBounds; node: SemanticTreeNode }[] = [];

  for (const node of nodes) {
    if (node.namespace !== "svg") continue;
    const tag = tagOf(node);
    const name = node.id ? `#${node.id}` : node.tag;
    const where = { ...sample, ...(node.id ? { nodeId: node.id } : {}), ...(node.path ? { nodePath: node.path } : {}) };
    const parent = ancestry.get(node.parentPath ?? "");
    const viewports = parent?.viewports ?? [];
    const { invalidAttributes, viewport, hidden } = node.vectorCheck ?? {};
    const definition = parent?.definition === true || definitions.has(tag);
    if (node.path) ancestry.set(node.path, { definition, viewports: viewport ? [...viewports, viewport] : viewports });
    if (invalidAttributes?.length) {
      issues.push({ ...where, severity: "error", code: "VECTOR_NON_FINITE_ATTRIBUTE", message: `${name} has non-finite SVG attributes (${invalidAttributes.join(", ")})`, details: { attributes: invalidAttributes } });
      continue;
    }
    const box = node.bounds;
    if (definition || hidden || node.paint?.opacity === 0 || !drawings.has(tag) || !box ||
        ![box.x, box.y, box.width, box.height].every(Number.isFinite) ||
        box.width < 0 || box.height < 0 || (box.width === 0 && box.height === 0)) continue;
    const outside = exceeds(box, canvas);
    const text = tag === "text";
    const container = text ? viewports.find(viewport => exceeds(box, viewport)) : undefined;
    if (outside || container) {
      const limit = outside ? canvas : container!;
      const boundary = outside ? "canvas" : "Vector viewport";
      const whollyOutside = !intersects(box, limit, 0);
      issues.push({
        ...where, severity: "warning", code: text ? "VECTOR_TEXT_OUT_OF_BOUNDS" : "VECTOR_ELEMENT_OUTSIDE_CANVAS",
        message: `${name} ${whollyOutside ? "lies outside" : "extends beyond"} the ${boundary}${box.estimated ? " (estimated bounds)" : ""}`,
        details: { boundary, whollyOutside, estimated: box.estimated === true, ...(text ? { metrics: node.typography?.metricsSource ?? "heuristic" } : {}) },
      });
    }
    if (!text || !node.text?.trim() || !intersects(box, canvas, tolerance) ||
        viewports.some(viewport => !intersects(box, viewport, tolerance))) continue;
    labels.push({ box, node });
  }

  // Sweep along x. A pair is reported only once and must overlap inside the canvas.
  labels.sort((a, b) => a.box.x - b.box.x);
  for (const [i, { box, node }] of labels.entries()) {
    for (let j = i + 1; j < labels.length && labels[j]!.box.x < box.x + box.width - tolerance; j++) {
      const other = labels[j]!;
      if (!intersects(box, other.box, tolerance)) continue;
      const overlap = {
        x: Math.max(box.x, other.box.x),
        y: Math.max(box.y, other.box.y),
        width: Math.min(box.x + box.width, other.box.x + other.box.width) - Math.max(box.x, other.box.x),
        height: Math.min(box.y + box.height, other.box.y + other.box.height) - Math.max(box.y, other.box.y),
      };
      if (![canvas, ...(ancestry.get(node.path ?? "")?.viewports ?? []), ...(ancestry.get(other.node.path ?? "")?.viewports ?? [])]
        .every(limit => intersects(overlap, limit, tolerance))) continue;
      issues.push({
        ...sample, severity: "warning", code: "VECTOR_TEXT_OVERLAP",
        message: `${node.id ?? node.path ?? node.tag} overlaps ${other.node.id ?? other.node.path ?? other.node.tag} (estimated bounds)`,
        ...(node.id ? { nodeId: node.id } : {}),
        ...(node.path ? { nodePath: node.path } : {}),
        ...(other.node.id ? { relatedIds: [other.node.id] } : {}),
        details: { estimated: true, ...(other.node.path ? { otherPath: other.node.path } : {}) },
      });
    }
  }
  return issues;
}
