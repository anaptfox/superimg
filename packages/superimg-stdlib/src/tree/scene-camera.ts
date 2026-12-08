import type {
  Camera, CameraTarget, ResolvedCamera, SceneBounds, SceneMatrix, ScenePoint,
} from "../scene-types.js";

type Viewport = Pick<SceneBounds, "width" | "height">;

function finite(value: number, label: string): number {
  if (!Number.isFinite(value)) throw new TypeError(`${label} must be finite`);
  return value;
}

function positive(value: number, label: string): number {
  if (finite(value, label) <= 0) throw new TypeError(`${label} must be positive`);
  return value;
}

function checkedBounds(bounds: SceneBounds): SceneBounds {
  finite(bounds.x, "Camera bounds.x");
  finite(bounds.y, "Camera bounds.y");
  if (finite(bounds.width, "Camera bounds.width") < 0 || finite(bounds.height, "Camera bounds.height") < 0)
    throw new TypeError("Camera bounds dimensions must be nonnegative");
  return bounds;
}

function rotate(point: ScenePoint, rotation: number): ScenePoint {
  const radians = rotation * (Math.PI / 180);
  const cos = Math.cos(radians), sin = Math.sin(radians);
  return { x: point.x * cos - point.y * sin, y: point.x * sin + point.y * cos };
}

function rotatedBounds(bounds: SceneBounds, rotation: number): SceneBounds {
  const corners = [
    { x: bounds.x, y: bounds.y },
    { x: bounds.x + bounds.width, y: bounds.y },
    { x: bounds.x, y: bounds.y + bounds.height },
    { x: bounds.x + bounds.width, y: bounds.y + bounds.height },
  ].map(point => rotate(point, rotation));
  const x = Math.min(...corners.map(point => point.x));
  const y = Math.min(...corners.map(point => point.y));
  return { x, y, width: Math.max(...corners.map(point => point.x)) - x, height: Math.max(...corners.map(point => point.y)) - y };
}

function boundedOffset(offset: number, start: number, extent: number, screen: number, zoom: number): number {
  const first = -start * zoom;
  const reach = screen === extent ? extent * (1 - zoom) : screen - extent * zoom;
  const last = first + reach;
  return Math.max(Math.min(first, last), Math.min(Math.max(first, last), offset));
}

export function cameraMatrix(camera: ResolvedCamera): SceneMatrix {
  const { x: a, y: b } = rotate({ x: camera.zoom, y: 0 }, camera.rotation);
  return { a, b, c: -b || 0, d: a, e: camera.x, f: camera.y };
}

/** Resolve target intent into a world-to-viewport similarity transform. */
export function resolveCamera(
  camera: Camera,
  viewport: Viewport,
  lookup?: (target: Exclude<CameraTarget, SceneBounds>, mode: "focus" | "fit") => SceneBounds | undefined,
): ResolvedCamera {
  const width = positive(viewport.width, "Viewport width");
  const height = positive(viewport.height, "Viewport height");
  if (camera.follow) throw new TypeError("Use an explicit camera position or fit target; follow has no implicit spatial clock");
  const rotation = finite(camera.rotation ?? 0, "Camera rotation");
  let zoom = positive(camera.focus?.zoom ?? camera.zoom ?? 1, "Camera zoom");
  const maxZoom = camera.maxZoom === undefined ? Infinity : positive(camera.maxZoom, "Camera maxZoom");
  const targetBounds = (target: CameraTarget): SceneBounds => {
    if (typeof target === "object" && "width" in target) return checkedBounds(target);
    const result = lookup?.(target, camera.focus ? "focus" : "fit");
    if (!result) {
      const name = typeof target === "string" ? target : `${target.instance}/${target.anchor}`;
      throw new TypeError(`Camera ${camera.focus ? "focus" : "fit"} target unavailable: ${name}`);
    }
    return checkedBounds(result);
  };
  const align = camera.align ?? { x: 0.5, y: 0.5 };
  const ax = finite(align.x, "Camera align.x"), ay = finite(align.y, "Camera align.y");
  const origin = rotate({ x: finite(camera.x ?? 0, "Camera x"), y: finite(camera.y ?? 0, "Camera y") }, rotation);
  let fitBounds: SceneBounds | undefined;
  let padding = 0;
  if (camera.focus) {
    const target = targetBounds(camera.focus.target);
    fitBounds = { ...rotate({ x: target.x + target.width / 2, y: target.y + target.height / 2 }, rotation), width: 0, height: 0 };
  } else if (camera.fit) {
    const targets = camera.fit.targets ?? [camera.fit.target];
    if (!targets.length) throw new TypeError("Camera fit requires targets");
    const boxes = targets.map(target => rotatedBounds(targetBounds(target), rotation));
    const x = Math.min(...boxes.map(box => box.x));
    const y = Math.min(...boxes.map(box => box.y));
    fitBounds = { x, y, width: Math.max(...boxes.map(box => box.x + box.width)) - x, height: Math.max(...boxes.map(box => box.y + box.height)) - y };
    padding = finite(camera.fit.padding ?? 0, "Camera fit padding");
    if (padding < 0 || width <= 2 * padding || height <= 2 * padding)
      throw new TypeError("Camera fit padding leaves no viewport");
    if (fitBounds.width || fitBounds.height) {
      zoom = Math.min(
        fitBounds.width ? (width - 2 * padding) / fitBounds.width : Infinity,
        fitBounds.height ? (height - 2 * padding) / fitBounds.height : Infinity,
      );
    }
  }
  zoom = positive(Math.min(zoom, maxZoom), "Resolved camera zoom");
  let x = -origin.x * zoom, y = -origin.y * zoom;
  if (fitBounds) {
    const targetX = align.unit === "px" ? ax : padding + (width - 2 * padding - fitBounds.width * zoom) * ax;
    const targetY = align.unit === "px" ? ay : padding + (height - 2 * padding - fitBounds.height * zoom) * ay;
    x = targetX - fitBounds.x * zoom;
    y = targetY - fitBounds.y * zoom;
  }
  if (camera.clampTo) {
    const box = rotatedBounds(checkedBounds(camera.clampTo), rotation);
    x = boundedOffset(x, box.x, box.width, width, zoom);
    y = boundedOffset(y, box.y, box.height, height, zoom);
  }
  return { x: finite(x, "Resolved camera x") || 0, y: finite(y, "Resolved camera y") || 0, zoom, rotation };
}

/** Van Wijk–Nuij zoom and pan between resolved cameras, with shortest-path rotation. */
export function interpolateCamera(
  from: ResolvedCamera, to: ResolvedCamera, progress: number, viewport: Viewport,
): ResolvedCamera {
  const center = {
    x: positive(viewport.width, "Viewport width") / 2,
    y: positive(viewport.height, "Viewport height") / 2,
  };
  const t = Math.max(0, Math.min(1, finite(progress, "Camera progress")));
  const worldCenter = (view: ResolvedCamera) => {
    const zoom = positive(view.zoom, "Camera zoom");
    return rotate({ x: (center.x - finite(view.x, "Camera x")) / zoom, y: (center.y - finite(view.y, "Camera y")) / zoom }, -finite(view.rotation, "Camera rotation"));
  };
  const p0 = worldCenter(from), p1 = worldCenter(to);
  if (t === 0) return { ...from };
  if (t === 1) return { ...to };
  const d = Math.hypot(p1.x - p0.x, p1.y - p0.y);
  const extent = Math.max(viewport.width, viewport.height);
  const w0 = extent / from.zoom, w1 = extent / to.zoom;
  let u = t;
  let zoom = Math.exp((1 - t) * Math.log(from.zoom) + t * Math.log(to.zoom));
  if (d > 1e-6 * Math.min(w0, w1)) {
    // Normalize the input lengths before squaring. rho² = 2 gives the standard smooth zoom.
    const unit = Math.max(d, w0, w1);
    const a = w0 / unit, b = w1 / unit, dist = d / unit;
    const delta = (b - a) * (b + a);
    const r0 = -Math.asinh((delta + 4 * dist * dist) / (4 * a * dist));
    const r1 = -Math.asinh((delta - 4 * dist * dist) / (4 * b * dist));
    const r = r0 + (r1 - r0) * t;
    u = a * Math.sinh(r - r0) / (2 * dist * Math.cosh(r));
    zoom = from.zoom * Math.cosh(r) / Math.cosh(r0);
  }
  const rotation = from.rotation + ((((to.rotation - from.rotation + 180) % 360) + 360) % 360 - 180) * t;
  const point = rotate({ x: p0.x + (p1.x - p0.x) * u, y: p0.y + (p1.y - p0.y) * u }, rotation);
  return { x: finite(center.x - point.x * zoom, "Interpolated camera x"), y: finite(center.y - point.y * zoom, "Interpolated camera y"), zoom: positive(zoom, "Interpolated camera zoom"), rotation };
}
