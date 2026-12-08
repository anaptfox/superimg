//! Lightweight scene-tree traversal that delegates `Scene` nodes to their
//! attached `sceneResolver` without eagerly pulling the full spatial scene engine.

import type {
  MediaSemantic,
  ResolvedVisualPart,
  SceneBounds,
  SceneNodeSnapshot,
  SceneRuntimeInput,
} from "../scene-types.js";
import type { MediaChild, MediaElement, MediaNode } from "./node-types.js";
import { isMediaElement } from "./h.js";

export function assertId(id: string): void {
  if (typeof id !== "string" || !id || id.trim() !== id)
    throw new TypeError("Scene identities must be nonempty trimmed strings");
}

export const qualify = (scope: string, id: string): string =>
  `${scope}/${encodeURIComponent(id)}`;

export function semanticNode(
  id: string,
  semantic: MediaSemantic = {},
  parentId: string | null = null,
): SceneNodeSnapshot {
  const actions = [...new Set(semantic.actions ?? [])];
  for (const a of actions)
    if (!/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(a))
      throw new TypeError(`Invalid scene action ${a}`);
  return {
    id,
    kind: semantic.kind ?? "instance",
    role: semantic.role ?? null,
    label: semantic.label ?? null,
    state: semantic.state ?? null,
    space: semantic.space ?? "world",
    parentId,
    childIds: [],
    tags: [...(semantic.tags ?? [])],
    actions,
    ...(semantic.hit ? { hit: { ...semantic.hit } } : {}),
    ...(semantic.origin ? { origin: { ...semantic.origin } } : {}),
    visible: true,
    opacity: 1,
    transform: {},
    animation: null,
    properties: {},
    metadata: { ...(semantic.metadata ?? {}) },
  };
}

export function semanticAttrs(node: SceneNodeSnapshot): Record<string, unknown> {
  return {
    "data-si-node": node.id,
    ...(node.actions.length
      ? { "data-si-actions": node.actions.join(" ") }
      : {}),
  };
}

export function mapChild(
  c: MediaChild,
  fn: (n: MediaNode) => MediaNode,
): MediaChild {
  return Array.isArray(c) ? mapChildren(c, fn) : isMediaElement(c) ? fn(c) : c;
}

// Read array elements directly: serialization never delegates to caller methods or species.
export function mapChildren(
  children: readonly MediaChild[],
  fn: (n: MediaNode) => MediaNode,
): readonly MediaChild[] {
  let changed: MediaChild[] | undefined;
  for (let index = 0; index < children.length; index++) {
    const child = children[index],
      next = mapChild(child, fn);
    if (!changed && next !== child) {
      changed = [];
      for (let before = 0; before < index; before++)
        changed.push(children[before]);
    }
    if (changed) changed.push(next);
  }
  return changed ?? children;
}

export interface ResolveSceneOptions {
  readonly prefix?: string;
  readonly runtime?: SceneRuntimeInput;
  /** Observes each resolved paint occurrence in the same order as the authored scene. */
  readonly onPaintPart?: (
    part: ResolvedVisualPart,
    content: MediaNode,
    bounds: SceneBounds,
    opacity: number,
  ) => void;
}

/** Resolve once into an ordinary tree and a packet describing that exact tree. */
export function resolveSceneTree(
  tree: MediaNode,
  options: ResolveSceneOptions = {},
): MediaNode {
  if (tree.type === "Instance" || tree.type === "AnchorLink")
    throw new TypeError(`${tree.type} must be placed inside Scene`);
  if (tree.type === "Scene") {
    if (!tree.sceneResolver)
      throw new TypeError("Use Scene() to create an authored spatial scene");
    return tree.sceneResolver(options);
  }
  const children = mapChildren(tree.children, (n) =>
    resolveSceneTree(n, options),
  );
  const sem = tree.props.semantic;
  const semanticId = sem ? (sem.id ?? tree.props.id ?? tree.props.entity) : undefined;
  const originOnly =
    sem !== undefined &&
    semanticId === undefined &&
    sem.origin !== undefined &&
    !sem.actions?.length &&
    sem.hit === undefined;
  if (sem && !originOnly) assertId(semanticId ?? "");
  const props =
    sem && !originOnly && typeof tree.props["data-si-node"] !== "string"
      ? {
          ...tree.props,
          ...semanticAttrs(
            semanticNode(
              qualify(options.prefix ?? "media", semanticId ?? ""),
              sem,
            ),
          ),
        }
      : tree.props;
  return props === tree.props && children === tree.children
    ? tree
    : { ...tree, props, children };
}
