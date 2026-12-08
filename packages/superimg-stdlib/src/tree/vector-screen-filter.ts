import { h, isMediaElement } from "./h.js";
import type { MediaElement } from "./node-types.js";
import { IDENTITY, multiply, parseSvgTransform, vectorViewMatrix, type Matrix } from "./vector-geometry.js";

function inverseLinear({ a, b, c, d }: Matrix): Matrix | undefined {
  const determinant = a * d - b * c;
  if (determinant === 0 || !Number.isFinite(determinant)) return undefined;
  const result = { a: d / determinant, b: -b / determinant, c: -c / determinant, d: a / determinant, e: 0, f: 0 };
  return Object.values(result).every(Number.isFinite) ? result : undefined;
}

function linearTransform({ a, b, c, d }: Matrix): string {
  return `matrix(${a} ${b} ${c} ${d} 0 0)`;
}

function filterId(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  return /^url\(\s*(['"]?)#([^\s)'"]+)\1\s*\)$/.exec(value)?.[2] ?? value.replace(/^#/, "");
}

/**
 * Sandwich the source geometry between inverse and forward ancestor matrices.
 * The filter is evaluated on the outer wrapper, where one unit is a stage unit.
 */
export function lowerScreenFilters(root: MediaElement, serializeTransform: (value: unknown) => string | undefined): MediaElement {
  const screenFilters = new Set<string>();
  function gather(node: MediaElement) {
    if (node.type === "VectorFilter" && node.props.space === "screen" && typeof node.props.id === "string") {
      if (node.props.primitiveUnits === "objectBoundingBox") {
        throw new TypeError('A screen-space filter requires primitiveUnits="userSpaceOnUse"');
      }
      screenFilters.add(node.props.id);
    }
    for (const child of node.children) {
      if (isMediaElement(child) && child.type !== "Vector") gather(child);
    }
  }
  gather(root);
  if (!screenFilters.size) return root;

  function visit(node: MediaElement, parentMatrix: Matrix | undefined): MediaElement {
    const local = parseSvgTransform(serializeTransform(node.props.transform) ?? "");
    let matrix = parentMatrix && local ? multiply(parentMatrix, local) : undefined;
    if (matrix && (node.type === "Vector" || node.type === "VectorViewport")) {
      matrix = multiply(matrix, vectorViewMatrix(node));
    }
    const children = node.children.map(child => isMediaElement(child) && child.type !== "Vector" ? visit(child, matrix) : child);
    const updated = children.some((child, index) => child !== node.children[index]) ? { ...node, children } : node;
    const id = filterId(node.props.filter);
    if (!id || !screenFilters.has(id)) return updated;
    if (node === root || node.props.clip || node.props.mask) {
      throw new TypeError("A screen-space filter must target a Vector descendant without its own clip or mask; apply those on an enclosing group");
    }
    const inverse = parentMatrix && inverseLinear(parentMatrix);
    if (!inverse || !parentMatrix) return updated; // A zero-scale ancestor paints no area.
    const { filter, ...props } = updated.props;
    return h("VectorGroup", { filter, transform: linearTransform(inverse) },
      h("VectorGroup", { transform: linearTransform(parentMatrix) }, { ...updated, props }));
  }
  return visit(root, IDENTITY);
}
