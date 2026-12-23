/**
 * Hierarchical 2D articulated figures and similarity-transform joints.
 *
 * Each `Joint` carries a world-space position `(x, y)`, orientation `angle` (radians),
 * and uniform `scale`. Child joints and points transform relative to their parent.
 */

export interface Joint {
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  readonly scale: number;
}

export interface Point2D {
  readonly x: number;
  readonly y: number;
}

export interface JointDef<K extends string = string> {
  /** Parent joint key. Omit or pass `null` to attach directly to the pose root. */
  readonly parent?: K | null | undefined;
  /** Local X offset from the parent joint. */
  readonly x: number;
  /** Local Y offset from the parent joint. */
  readonly y: number;
  /** Default rest rotation in radians relative to the parent. Defaults to 0. */
  readonly angle?: number | undefined;
  /** Default rest scale multiplier relative to the parent. Defaults to 1. */
  readonly scale?: number | undefined;
}

export interface FigureSpec<K extends string> {
  readonly joints: Readonly<Record<K, JointDef<NoInfer<K>>>>;
}

export interface JointProportion {
  /** Multiplier applied to the joint's local X offset. Defaults to 1. */
  readonly x?: number | undefined;
  /** Multiplier applied to the joint's local Y offset. Defaults to 1. */
  readonly y?: number | undefined;
  /** Multiplier applied to the joint's rest scale. Defaults to 1. */
  readonly scale?: number | undefined;
}

export interface FigureInstanceOptions<K extends string> {
  /** Uniform scale multiplier applied at the figure's root. Defaults to 1. */
  readonly scale?: number | undefined;
  /**
   * Per-joint proportion multipliers.
   * A number scales the joint's local `(x, y)` offsets; an object scales `x`, `y`, and/or `scale`.
   */
  readonly proportions?:
    | Partial<Record<NoInfer<K>, number | JointProportion>>
    | undefined;
}

export interface ArticulatedFigure<K extends string> {
  /** Joint keys in topological (parent-before-child) evaluation order. */
  readonly joints: readonly K[];
  /**
   * Evaluate world-space transforms for all joints starting from `root`.
   * Optional `angles` add to each joint's rest angle; optional `scales` multiply each joint's rest scale.
   */
  pose(
    root: Joint,
    angles?: Partial<Record<K, number>>,
    scales?: Partial<Record<K, number>>,
  ): Record<K, Joint>;
  /**
   * Create a derived figure instance with uniform scale and/or per-joint proportion overrides.
   */
  instance(options?: FigureInstanceOptions<K>): ArticulatedFigure<K>;
}

function assertFinite(value: number, name: string): void {
  if (!Number.isFinite(value)) {
    throw new RangeError(`figure ${name} must be a finite number`);
  }
}

/**
 * Compute a child `Joint` from a `parent` joint and local offset/rotation/scale.
 */
export function joint(
  parent: Joint,
  x: number,
  y: number,
  angle = 0,
  scale = 1,
): Joint {
  const c = parent.scale * Math.cos(parent.angle);
  const s = parent.scale * Math.sin(parent.angle);
  return {
    x: parent.x + x * c - y * s,
    y: parent.y + x * s + y * c,
    angle: parent.angle + angle,
    scale: scale * parent.scale,
  };
}

/**
 * Transform a local point `(x, y)` in joint `j`'s frame into world coordinates.
 */
export function transformPoint(j: Joint, x: number, y: number): Point2D {
  const c = j.scale * Math.cos(j.angle);
  const s = j.scale * Math.sin(j.angle);
  return {
    x: j.x + x * c - y * s,
    y: j.y + x * s + y * c,
  };
}

interface NormalizedJoint<K extends string> {
  readonly key: K;
  readonly parent: K | null;
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  readonly scale: number;
}

function createFigure<K extends string>(
  ordered: readonly NormalizedJoint<K>[],
  byKey: ReadonlyMap<K, NormalizedJoint<K>>,
  rootScale: number,
): ArticulatedFigure<K> {
  const jointNames: readonly K[] = Object.freeze(ordered.map((j) => j.key));

  function pose(
    root: Joint,
    angles?: Partial<Record<K, number>>,
    scales?: Partial<Record<K, number>>,
  ): Record<K, Joint> {
    const baseRoot: Joint =
      rootScale === 1
        ? root
        : {
            x: root.x,
            y: root.y,
            angle: root.angle,
            scale: root.scale * rootScale,
          };

    const result = {} as Record<K, Joint>;
    for (let i = 0; i < ordered.length; i++) {
      const def = ordered[i]!;
      const parentJoint = def.parent !== null ? result[def.parent] : baseRoot;
      const deltaAngle = angles?.[def.key] ?? 0;
      const scaleMult = scales?.[def.key] ?? 1;
      result[def.key] = joint(
        parentJoint,
        def.x,
        def.y,
        def.angle + deltaAngle,
        def.scale * scaleMult,
      );
    }
    return result;
  }

  function instance(
    options: FigureInstanceOptions<K> = {},
  ): ArticulatedFigure<K> {
    const scaleMult = options.scale ?? 1;
    assertFinite(scaleMult, "instance scale");
    const proportions = options.proportions;

    if (proportions) {
      for (const key of Object.keys(proportions) as K[]) {
        if (!byKey.has(key)) {
          throw new RangeError(`Unknown joint in proportions: "${key}"`);
        }
      }
    }

    const nextOrdered: NormalizedJoint<K>[] = [];
    const nextByKey = new Map<K, NormalizedJoint<K>>();

    for (const def of ordered) {
      const prop = proportions?.[def.key];
      let next = def;
      if (prop !== undefined) {
        if (typeof prop === "number") {
          assertFinite(prop, `proportion "${def.key}"`);
          next = {
            ...def,
            x: def.x * prop,
            y: def.y * prop,
          };
        } else {
          const px = prop.x ?? 1;
          const py = prop.y ?? 1;
          const ps = prop.scale ?? 1;
          assertFinite(px, `proportion "${def.key}".x`);
          assertFinite(py, `proportion "${def.key}".y`);
          assertFinite(ps, `proportion "${def.key}".scale`);
          next = {
            ...def,
            x: def.x * px,
            y: def.y * py,
            scale: def.scale * ps,
          };
        }
      }
      nextOrdered.push(next);
      nextByKey.set(next.key, next);
    }

    return createFigure(nextOrdered, nextByKey, rootScale * scaleMult);
  }

  return {
    joints: jointNames,
    pose,
    instance,
  };
}

/**
 * Define a hierarchical articulated figure with parent-relative joints.
 */
export function figure<K extends string>(
  spec: FigureSpec<K>,
): ArticulatedFigure<K> {
  const keys = Object.keys(spec.joints) as K[];
  const byKey = new Map<K, NormalizedJoint<K>>();

  for (const key of keys) {
    const def = spec.joints[key];
    const x = def.x;
    const y = def.y;
    const angle = def.angle ?? 0;
    const scale = def.scale ?? 1;
    assertFinite(x, `joint "${key}".x`);
    assertFinite(y, `joint "${key}".y`);
    assertFinite(angle, `joint "${key}".angle`);
    assertFinite(scale, `joint "${key}".scale`);

    const parent = def.parent ?? null;
    if (parent !== null && !Object.prototype.hasOwnProperty.call(spec.joints, parent)) {
      throw new RangeError(`Unknown parent joint "${parent}" referenced by "${key}"`);
    }

    byKey.set(key, { key, parent, x, y, angle, scale });
  }

  // Topological sort (parent before child) with cycle detection.
  const state = new Map<K, 1 | 2>(); // 1 = visiting, 2 = visited
  const ordered: NormalizedJoint<K>[] = [];

  function visit(key: K): void {
    const s = state.get(key);
    if (s === 2) return;
    if (s === 1) {
      throw new RangeError(`Cycle detected in figure joint hierarchy at "${key}"`);
    }
    state.set(key, 1);
    const node = byKey.get(key)!;
    if (node.parent !== null) {
      visit(node.parent);
    }
    state.set(key, 2);
    ordered.push(node);
  }

  for (const key of keys) {
    visit(key);
  }

  return createFigure(ordered, byKey, 1);
}

/** Solve a planar arm in world units. Shoulder is absolute, elbow is relative, both in radians. */
export function reach(origin: Point2D, target: Point2D, upper: number, lower: number, bend: 1 | -1 = 1) {
  const dx = target.x - origin.x, dy = target.y - origin.y;
  const d = Math.hypot(dx, dy);
  if (![upper, lower, d].every(Number.isFinite) || upper <= 0 || lower <= 0 ||
      d === 0 || d > upper + lower || d < Math.abs(upper - lower)) {
    throw new RangeError("Unreachable or degenerate two-link target");
  }
  const cosine = (d * d - upper * upper - lower * lower) / (2 * upper * lower);
  const elbow = bend * Math.acos(Math.max(-1, Math.min(1, cosine)));
  return {
    shoulder: Math.atan2(dy, dx) - Math.atan2(lower * Math.sin(elbow), upper + lower * Math.cos(elbow)),
    elbow,
  };
}
