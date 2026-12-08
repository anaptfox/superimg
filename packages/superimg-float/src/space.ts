//! Spatial placement & etiquette targeting Quark's `quark-space` contract.
//! Enforces the strict 2-window ceiling: 1 `stage` surface + 1 optional
//! composite `hud` overlay anchored to `stage` (never 7 fragmented windows).

export type FloatBand = "wallpaper" | "normal" | "floating" | "status" | "companion";

export type FloatEdge =
  | "top-left"
  | "top-center"
  | "top-right"
  | "center-left"
  | "center"
  | "center-right"
  | "bottom-left"
  | "bottom-center"
  | "bottom-right";

export type FloatDisplaySelector = "primary" | "first-non-full-screen" | { readonly uuid: string };

export interface FloatRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface FloatDisplayInfo {
  readonly uuid: string;
  readonly primary: boolean;
  readonly workArea: FloatRect;
  readonly fullScreen: boolean;
  readonly scale: number;
}

export interface FloatSpaceField {
  readonly displays: readonly FloatDisplayInfo[];
  readonly reduceMotion?: boolean;
}

/** Structural subset of `@quark/electron/space` `Constraint`. */
export type FloatSpaceConstraint =
  | { readonly kind: "at"; readonly x: number; readonly y: number }
  | { readonly kind: "dock"; readonly display: FloatDisplaySelector; readonly edge: FloatEdge; readonly inset: readonly [number, number] }
  | { readonly kind: "anchor-to"; readonly target: string; readonly side: "top" | "bottom" | "left" | "right"; readonly align: "start" | "center" | "end"; readonly gap: number }
  | { readonly kind: "flip-to-fit-work-area" }
  | { readonly kind: "clamp-to-work-area" }
  | { readonly kind: "avoid-full-screen"; readonly fallback: "hide" | "move-to-free-display" | "stay" };

export interface FloatEtiquette {
  readonly pauseWhenInactive: boolean;
  readonly pauseWhenOccluded: boolean;
  readonly respectReduceMotion: boolean;
}

export interface FloatPresenceDeclaration {
  readonly key: "stage" | "hud";
  readonly size: readonly [number, number];
  readonly band: FloatBand;
  readonly stacking: "above-applications" | "above-full-screen";
  readonly spaces: readonly ("all" | "full-screen-auxiliary")[];
  readonly place: readonly FloatSpaceConstraint[];
  readonly etiquette: FloatEtiquette;
  readonly gesture: { readonly click: boolean; readonly dragSlop: number | null };
}

export interface FloatPlacementPreference {
  readonly displayUuid?: string;
  readonly edge?: FloatEdge;
  readonly inset?: readonly [number, number];
  readonly customPosition?: readonly [number, number];
  readonly aboveFullScreen?: boolean;
}

export interface BuildFloatSpaceOptions {
  readonly stageSize: readonly [number, number];
  readonly hudVisible: boolean;
  readonly hudSize?: readonly [number, number];
  readonly placement?: FloatPlacementPreference;
}

export interface SolvedFloatSurface {
  readonly key: "stage" | "hud";
  readonly rect: FloatRect;
  readonly visible: boolean;
  readonly displayUuid: string | null;
  readonly transitionsSuppressed: boolean;
  readonly steps: readonly string[];
}

/** Hard invariant: SuperImg Float NEVER spawns more than 2 surfaces (stage + composite HUD). */
export const MAX_FLOAT_SURFACES = 2 as const;

/**
 * Emit Quark `quark-space`-compatible presence declarations for SuperImg Float.
 * Always emits 1 surface (`stage`) when HUD is hidden, or 2 surfaces (`stage` +
 * anchored composite `hud`) when HUD is visible.
 */
export function buildFloatSpaceSpec(options: BuildFloatSpaceOptions): readonly FloatPresenceDeclaration[] {
  const pref = options.placement ?? {};
  const aboveFullScreen = pref.aboveFullScreen === true;
  const displaySelector: FloatDisplaySelector = pref.displayUuid
    ? { uuid: pref.displayUuid }
    : "first-non-full-screen";
  const edge: FloatEdge = pref.edge ?? "bottom-right";
  const inset: readonly [number, number] = pref.inset ?? [24, 24];

  const stageConstraints: FloatSpaceConstraint[] = pref.customPosition
    ? [
        { kind: "at", x: pref.customPosition[0], y: pref.customPosition[1] },
        { kind: "avoid-full-screen", fallback: aboveFullScreen ? "stay" : "move-to-free-display" },
        { kind: "clamp-to-work-area" },
      ]
    : [
        { kind: "dock", display: displaySelector, edge, inset },
        { kind: "avoid-full-screen", fallback: aboveFullScreen ? "stay" : "move-to-free-display" },
        { kind: "clamp-to-work-area" },
      ];

  const stage: FloatPresenceDeclaration = {
    key: "stage",
    size: [Math.max(120, Math.round(options.stageSize[0])), Math.max(80, Math.round(options.stageSize[1]))],
    band: "floating",
    stacking: aboveFullScreen ? "above-full-screen" : "above-applications",
    spaces: aboveFullScreen ? ["all", "full-screen-auxiliary"] : ["all"],
    place: stageConstraints,
    etiquette: {
      pauseWhenInactive: false,
      pauseWhenOccluded: true,
      respectReduceMotion: true,
    },
    gesture: { click: true, dragSlop: 4 },
  };

  if (!options.hudVisible) {
    return [stage];
  }

  const hudWidth = Math.max(260, Math.round(options.hudSize?.[0] ?? Math.min(stage.size[0], 560)));
  const hudHeight = Math.max(44, Math.round(options.hudSize?.[1] ?? 76));

  const hud: FloatPresenceDeclaration = {
    key: "hud",
    size: [hudWidth, hudHeight],
    band: "floating",
    stacking: stage.stacking,
    spaces: stage.spaces,
    place: [
      { kind: "anchor-to", target: "stage", side: "bottom", align: "center", gap: 10 },
      { kind: "flip-to-fit-work-area" },
      { kind: "clamp-to-work-area" },
    ],
    etiquette: {
      pauseWhenInactive: false,
      pauseWhenOccluded: true,
      respectReduceMotion: true,
    },
    gesture: { click: true, dragSlop: null },
  };

  const result = [stage, hud] as const;
  if (result.length > MAX_FLOAT_SURFACES) {
    throw new Error(`Float surface budget exceeded (${result.length} > ${MAX_FLOAT_SURFACES})`);
  }
  return result;
}

function selectDisplay(
  displays: readonly FloatDisplayInfo[],
  selector: FloatDisplaySelector,
): FloatDisplayInfo | undefined {
  if (displays.length === 0) return undefined;
  if (typeof selector === "object" && "uuid" in selector) {
    return displays.find((d) => d.uuid === selector.uuid) ?? displays.find((d) => d.primary) ?? displays[0];
  }
  if (selector === "first-non-full-screen") {
    return displays.find((d) => !d.fullScreen) ?? displays.find((d) => d.primary) ?? displays[0];
  }
  return displays.find((d) => d.primary) ?? displays[0];
}

function dockPosition(work: FloatRect, size: readonly [number, number], edge: FloatEdge, inset: readonly [number, number]): [number, number] {
  const [w, h] = size;
  const [ix, iy] = inset;
  const x = edge.endsWith("left")
    ? work.x + ix
    : edge.endsWith("right")
      ? work.x + work.width - w - ix
      : work.x + (work.width - w) / 2;
  const y = edge.startsWith("top")
    ? work.y + iy
    : edge.startsWith("bottom")
      ? work.y + work.height - h - iy
      : work.y + (work.height - h) / 2;
  return [Math.round(x), Math.round(y)];
}

function clampRect(rect: FloatRect, work: FloatRect): FloatRect {
  const width = Math.min(rect.width, work.width);
  const height = Math.min(rect.height, work.height);
  const x = Math.max(work.x, Math.min(rect.x, work.x + work.width - width));
  const y = Math.max(work.y, Math.min(rect.y, work.y + work.height - height));
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
}

/**
 * Pure deterministic placement solver mirroring `quark-space` constraints for
 * headless CI, fallback hosts, and placement verification.
 */
export function solveFloatPlacement(
  declarations: readonly FloatPresenceDeclaration[],
  field: FloatSpaceField,
): readonly SolvedFloatSurface[] {
  if (declarations.length > MAX_FLOAT_SURFACES) {
    throw new Error(`Float refuses >${MAX_FLOAT_SURFACES} surfaces (received ${declarations.length})`);
  }

  const solvedMap = new Map<string, SolvedFloatSurface>();
  const results: SolvedFloatSurface[] = [];

  for (const decl of declarations) {
    const steps: string[] = [];
    let display = selectDisplay(field.displays, "primary");
    let rect: FloatRect = { x: 0, y: 0, width: decl.size[0], height: decl.size[1] };
    let visible = display !== undefined;
    let anchorTarget: FloatRect | undefined;
    let anchorSide: "top" | "bottom" | "left" | "right" = "bottom";
    let anchorGap = 10;

    for (const c of decl.place) {
      if (c.kind === "at") {
        rect = { ...rect, x: c.x, y: c.y };
        display =
          field.displays.find(
            (d) =>
              c.x >= d.workArea.x &&
              c.x <= d.workArea.x + d.workArea.width &&
              c.y >= d.workArea.y &&
              c.y <= d.workArea.y + d.workArea.height,
          ) ?? display;
        steps.push(`at(${c.x},${c.y})`);
      } else if (c.kind === "dock") {
        display = selectDisplay(field.displays, c.display);
        if (display) {
          const [x, y] = dockPosition(display.workArea, decl.size, c.edge, c.inset);
          rect = { x, y, width: decl.size[0], height: decl.size[1] };
          steps.push(`dock(${display.uuid},${c.edge})`);
        }
      } else if (c.kind === "avoid-full-screen") {
        if (display?.fullScreen) {
          if (c.fallback === "hide") {
            visible = false;
            steps.push("avoid-full-screen:hide");
          } else if (c.fallback === "move-to-free-display") {
            const free = field.displays.find((d) => !d.fullScreen);
            if (free) {
              display = free;
              const [x, y] = dockPosition(free.workArea, decl.size, "bottom-right", [24, 24]);
              rect = { x, y, width: decl.size[0], height: decl.size[1] };
              steps.push(`avoid-full-screen:moved(${free.uuid})`);
            } else {
              visible = false;
              steps.push("avoid-full-screen:no-free-display-hide");
            }
          } else {
            steps.push("avoid-full-screen:stay");
          }
        }
      } else if (c.kind === "anchor-to") {
        const target = solvedMap.get(c.target);
        if (!target || !target.visible) {
          visible = false;
          steps.push(`anchor-to(${c.target}):hidden`);
        } else {
          anchorTarget = target.rect;
          anchorSide = c.side;
          anchorGap = c.gap;
          display = field.displays.find((d) => d.uuid === target.displayUuid) ?? display;
          const x =
            c.side === "left"
              ? target.rect.x - rect.width - c.gap
              : c.side === "right"
                ? target.rect.x + target.rect.width + c.gap
                : c.align === "start"
                  ? target.rect.x
                  : c.align === "end"
                    ? target.rect.x + target.rect.width - rect.width
                    : target.rect.x + (target.rect.width - rect.width) / 2;
          const y =
            c.side === "top"
              ? target.rect.y - rect.height - c.gap
              : c.side === "bottom"
                ? target.rect.y + target.rect.height + c.gap
                : target.rect.y + (target.rect.height - rect.height) / 2;
          rect = { x: Math.round(x), y: Math.round(y), width: rect.width, height: rect.height };
          steps.push(`anchor-to(${c.target},${c.side})`);
        }
      } else if (c.kind === "flip-to-fit-work-area" && display && anchorTarget) {
        const work = display.workArea;
        if (anchorSide === "bottom" && rect.y + rect.height > work.y + work.height) {
          rect = { ...rect, y: Math.round(anchorTarget.y - rect.height - anchorGap) };
          steps.push("flip-to-fit:top");
        } else if (anchorSide === "top" && rect.y < work.y) {
          rect = { ...rect, y: Math.round(anchorTarget.y + anchorTarget.height + anchorGap) };
          steps.push("flip-to-fit:bottom");
        }
      } else if (c.kind === "clamp-to-work-area" && display) {
        rect = clampRect(rect, display.workArea);
        steps.push("clamp-to-work-area");
      }
    }

    const solved: SolvedFloatSurface = {
      key: decl.key,
      rect,
      visible,
      displayUuid: display?.uuid ?? null,
      transitionsSuppressed: Boolean(field.reduceMotion && decl.etiquette.respectReduceMotion),
      steps,
    };
    solvedMap.set(decl.key, solved);
    results.push(solved);
  }

  return results;
}
