import type { SceneActionEvent } from "./contracts.js";

export type DelegatedAction = Pick<SceneActionEvent, "action" | "trigger" | "nodeId" | "frame" | "progress">;
interface ScenePosition {
  readonly sceneId: string;
  readonly frame: number;
}
interface Drag extends ScenePosition {
  readonly pointerId: number;
  readonly nodeId: string;
  readonly x: number;
  readonly width: number;
  progress: number;
}

const EVENTS = [
  "click", "pointerover", "pointerout", "focusin", "focusout",
  "pointerdown", "pointermove", "pointerup", "pointercancel", "keydown",
] as const;

function triggerOf(type: string): SceneActionEvent["trigger"] {
  switch (type) {
    case "pointerover": return "hover-enter";
    case "pointerout": return "hover-leave";
    case "focusin": return "focus";
    case "focusout": return "blur";
    case "pointerdown": return "scrub";
    default: return "click";
  }
}

/** Bind a gesture to one accepted scene/frame and measure its original control box. */
export function delegateSceneActions(
  document: Document,
  position: (continuingScrub: boolean) => ScenePosition | null,
  publish: (event: DelegatedAction) => void,
): () => void {
  let drag: Drag | undefined;
  const handle = (event: Event) => {
    const pointer = event as PointerEvent;
    if (event.type === "pointercancel") {
      if (drag?.pointerId === pointer.pointerId) drag = undefined;
      return;
    }
    if (event.type === "pointermove" || event.type === "pointerup") {
      if (!drag || drag.pointerId !== pointer.pointerId) return;
      const here = position(true);
      if (!here || here.sceneId !== drag.sceneId || here.frame !== drag.frame) {
        drag = undefined;
        return;
      }
      const gesture = drag;
      if (event.type === "pointerup") drag = undefined;
      else if (!(pointer.buttons & 1)) { drag = undefined; return; }
      const progress = horizontalProgress(pointer.clientX, gesture.x, gesture.width);
      if (progress !== gesture.progress) {
        gesture.progress = progress;
        publish({ action: "scrub", trigger: "scrub", nodeId: gesture.nodeId, frame: gesture.frame, progress });
      }
      return;
    }

    const here = position(false);
    const target = event.target as Element | null;
    const node = target?.closest?.("[data-si-node][data-si-actions]");
    if (!here || !node || node.closest("[data-si-scene-id]")?.getAttribute("data-si-scene-id") !== here.sceneId) return;
    const nodeId = node.getAttribute("data-si-node");
    if (!nodeId) return;
    const actions = (node.getAttribute("data-si-actions") ?? "").trim().split(/\s+/).filter(Boolean);
    const trigger = triggerOf(event.type);
    if (event.type === "keydown" && !["Enter", " "].includes((event as KeyboardEvent).key)) return;
    if (trigger !== "click" && trigger !== "scrub") {
      const related = (event as MouseEvent).relatedTarget;
      if (related && "nodeType" in related && node.contains(related as Node)) return;
    }

    if (trigger === "scrub") {
      if (!actions.includes("scrub") || pointer.button !== 0) return;
      const rect = node.getBoundingClientRect();
      if (rect.width <= 0) return;
      const progress = horizontalProgress(pointer.clientX, rect.left, rect.width);
      drag = { ...here, pointerId: pointer.pointerId, nodeId, x: rect.left, width: rect.width, progress };
      // Suppress text selection and native drag without depending on a rerenderable target.
      event.preventDefault();
      publish({ action: "scrub", trigger, nodeId, frame: here.frame, progress });
      return;
    }
    const action = trigger === "hover-enter" || trigger === "hover-leave" ? "hover"
      : trigger === "focus" || trigger === "blur" ? (actions.includes("focus") ? "focus" : "hover")
      : clickAction(target, actions);
    if (action && actions.includes(action)) {
      if (event.type === "keydown") event.preventDefault();
      publish({ action, trigger, nodeId, frame: here.frame });
    }
  };
  for (const event of EVENTS) document.addEventListener(event, handle, true);
  return () => {
    for (const event of EVENTS) document.removeEventListener(event, handle, true);
    drag = undefined;
  };
}

function clickAction(target: Element | null, actions: readonly string[]): string | undefined {
  const explicit = target?.closest?.("[data-si-action]")?.getAttribute("data-si-action");
  if (explicit && actions.includes(explicit)) return explicit;
  return actions.includes("click") ? "click" : actions.length === 1 ? actions[0] : undefined;
}

function horizontalProgress(clientX: number, left: number, width: number): number {
  return Math.max(0, Math.min(1, (clientX - left) / width));
}
