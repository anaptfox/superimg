//! Headless `createFakeFloatDesktop()` CI testing harness mirroring
//! `@quark/electron/testing` (`FakeDesktop`), verifying display hotplug,
//! full-screen avoidance, work-area clamping, strict `<= 2` window ceiling,
//! fast sequential `capturePage()`, and CAS surface waits without a display server.

import {
  createFloatBridge,
  createFloatController,
  type FloatController,
  type FloatStageDriver,
  type FloatSurfaceState,
  type SuperImgFloatBridge,
} from "./controller.js";
import {
  MAX_FLOAT_SURFACES,
  solveFloatPlacement,
  type FloatDisplayInfo,
  type FloatSpaceField,
  type SolvedFloatSurface,
} from "./space.js";

export interface FakeFloatDesktopOptions {
  readonly displays?: readonly FloatDisplayInfo[];
  readonly reduceMotion?: boolean;
  readonly initialState?: Partial<FloatSurfaceState>;
}

export interface FakeFloatDesktop {
  readonly controller: FloatController;
  readonly bridge: SuperImgFloatBridge;
  readonly seekLog: Array<{ readonly partId?: string; readonly seconds?: number }>;
  readonly captureLog: number[];
  getDisplays(): readonly FloatDisplayInfo[];
  setDisplays(displays: readonly FloatDisplayInfo[]): readonly SolvedFloatSurface[];
  setReduceMotion(reduced: boolean): readonly SolvedFloatSurface[];
  renderLayout(): readonly SolvedFloatSurface[];
  snapshot(key: "stage" | "hud"): SolvedFloatSurface | undefined;
}

const DEFAULT_DISPLAYS: readonly FloatDisplayInfo[] = [
  {
    uuid: "display-primary",
    primary: true,
    workArea: { x: 0, y: 25, width: 1728, height: 1055 },
    fullScreen: false,
    scale: 2,
  },
];

/**
 * Create a pure headless fake desktop for CI testing of `@foxworth/superimg-float`.
 * Enforces the `<= 2` surface budget on every layout pass and records every
 * `seekStage` and `capturePage` call.
 */
export function createFakeFloatDesktop(options: FakeFloatDesktopOptions = {}): FakeFloatDesktop {
  let displays: readonly FloatDisplayInfo[] = options.displays ?? DEFAULT_DISPLAYS;
  let reduceMotion = options.reduceMotion ?? false;
  let lastSolved: readonly SolvedFloatSurface[] = [];
  const seekLog: Array<{ readonly partId?: string; readonly seconds?: number }> = [];
  const captureLog: number[] = [];
  let captureSeq = 0;

  const driver: FloatStageDriver = {
    async seekStage(target) {
      seekLog.push(target);
    },
    async capturePage() {
      captureSeq += 1;
      captureLog.push(captureSeq);
      // Deterministic tiny PNG-like signature + sequence byte for headless tests.
      return new Uint8Array([0x89, 0x50, 0x4e, 0x47, captureSeq & 0xff]);
    },
  };

  const controller = createFloatController({
    ...(options.initialState ? { initialState: options.initialState } : {}),
    driver,
  });
  const bridge = createFloatBridge(controller);

  function renderLayout(): readonly SolvedFloatSurface[] {
    const spec = controller.spaceSpec();
    if (spec.length > MAX_FLOAT_SURFACES) {
      throw new Error(`FakeFloatDesktop invariant violated: ${spec.length} > ${MAX_FLOAT_SURFACES}`);
    }
    const field: FloatSpaceField = { displays, reduceMotion };
    lastSolved = solveFloatPlacement(spec, field);
    return lastSolved;
  }

  renderLayout();

  return {
    controller,
    bridge,
    seekLog,
    captureLog,
    getDisplays: () => displays,
    setDisplays(nextDisplays) {
      displays = nextDisplays;
      return renderLayout();
    },
    setReduceMotion(next) {
      reduceMotion = next;
      return renderLayout();
    },
    renderLayout,
    snapshot(key) {
      return lastSolved.find((s) => s.key === key);
    },
  };
}
