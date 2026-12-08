//! Packet Flow — Shared interactive systems-routing topology, ViewModel inputs,
//! Apple-spring failover state machine, and collision-free multi-aspect callouts.
//!
//! 100% pure 7-primitive + typed Vector output (`nativePortable: true`).

import {
  Fill,
  Frame,
  Stack,
  Text,
  Vector,
  defineInputs,
  getSafeBox,
  input,
  measureVectorBounds,
  vector,
  type InferInputs,
  type MediaElement,
  type RenderContext,
} from "@foxworth/superimg";
import {
  clamp,
  defineStateMachine,
  evaluateStateMachine,
  mix,
  morphPath,
  resolveSpatialLayout,
  type SpatialObstacle,
  type StateMachineEvaluation,
  type StateMachineEvent,
} from "@foxworth/superimg/stdlib";

export const PACKET_FLOW_INPUTS = defineInputs({
  load: input.number(0.42, {
    min: 0,
    max: 1,
    step: 0.05,
    label: "Traffic load",
  }),
  failover: input.boolean(false, {
    label: "Force failover",
  }),
  region: input.enum(["us-west", "eu-central", "ap-tokyo"] as const, "us-west", {
    label: "Ingress region",
  }),
  showLatency: input.boolean(true, {
    label: "Telemetry pills",
  }),
  injectSpike: input.trigger({
    label: "Inject spike",
  }),
  recover: input.trigger({
    label: "Recover primary",
  }),
});

export type PacketFlowInputs = InferInputs<typeof PACKET_FLOW_INPUTS.fields>;

export type PacketFlowStateValues = {
  readonly health: number;
  readonly rerouteMix: number;
  readonly packetSpeed: number;
  readonly alertGlow: number;
  readonly latencyMs: number;
};

export type PacketFlowRenderData = PacketFlowInputs & {
  /** Optional evaluation injected by `recordPath(..., { stateMachine })`. */
  readonly stateMachine?: StateMachineEvaluation<string, PacketFlowStateValues>;
};

export const NETWORK_STATE_MACHINE = defineStateMachine({
  id: "packet-flow-cluster",
  initial: "healthy",
  states: {
    healthy: {
      health: 1,
      rerouteMix: 0,
      packetSpeed: 0.42,
      alertGlow: 0.08,
      latencyMs: 14,
    },
    degraded: {
      health: 0.36,
      rerouteMix: 0.18,
      packetSpeed: 0.22,
      alertGlow: 0.92,
      latencyMs: 148,
    },
    rerouting: {
      health: 0.7,
      rerouteMix: 1,
      packetSpeed: 0.64,
      alertGlow: 0.48,
      latencyMs: 42,
    },
    recovered: {
      health: 0.96,
      rerouteMix: 1,
      packetSpeed: 0.54,
      alertGlow: 0.12,
      latencyMs: 21,
    },
  },
  transitions: [
    { from: "*", to: "degraded", trigger: "spike", easing: { duration: 0.38, bounce: 0.22 }, interruptible: true },
    { from: "*", to: "rerouting", trigger: "reroute", easing: { duration: 0.48, bounce: 0.26 }, interruptible: true },
    { from: "*", to: "recovered", trigger: "stabilize", easing: { duration: 0.5, bounce: 0.16 }, interruptible: true },
    { from: "*", to: "healthy", trigger: "recover", easing: { duration: 0.52, bounce: 0.18 }, interruptible: true },
  ],
});

export const PACKET_DEMO_EVENTS: readonly StateMachineEvent[] = [
  { atSeconds: 1.6, trigger: "spike" },
  { atSeconds: 3.1, trigger: "reroute" },
  { atSeconds: 5.0, trigger: "stabilize" },
  { atSeconds: 6.7, trigger: "recover" },
];

// Topology coordinates in a 680x360 logical diagram space.
const INGRESS_PATH = "M 92 184 C 156 184 202 184 276 184";
const ROUTE_PRIMARY = "M 276 184 C 364 184 416 254 576 254";
const ROUTE_FAILOVER = "M 276 184 C 356 184 408 106 576 106";

const TOPOLOGY_SOURCE = "examples/showcase/packet-flow/topology.ts";

function resolveClusterState(
  data: Partial<PacketFlowRenderData>,
  seconds: number,
): StateMachineEvaluation<string, PacketFlowStateValues> {
  if (data.stateMachine) return data.stateMachine;

  const spikeCount = typeof data.injectSpike === "number" ? data.injectSpike : 0;
  const recoverCount = typeof data.recover === "number" ? data.recover : 0;
  const failover = data.failover === true;

  if (failover || spikeCount > 0 || recoverCount > 0) {
    const events: StateMachineEvent[] = [];
    if (failover) {
      events.push({ atSeconds: 0, trigger: "reroute" });
    }
    if (spikeCount > recoverCount) {
      events.push({ atSeconds: Math.max(0, seconds - 0.2), trigger: failover ? "reroute" : "spike" });
    } else if (recoverCount > 0 && !failover) {
      events.push({ atSeconds: Math.max(0, seconds - 0.2), trigger: "recover" });
    }
    return evaluateStateMachine(NETWORK_STATE_MACHINE, events, seconds) as StateMachineEvaluation<string, PacketFlowStateValues>;
  }

  return evaluateStateMachine(NETWORK_STATE_MACHINE, PACKET_DEMO_EVENTS, seconds) as StateMachineEvaluation<string, PacketFlowStateValues>;
}

export function renderPacketFlow(ctx: RenderContext<PacketFlowRenderData>): MediaElement {
  const { width, height, timeline, reducedMotion } = ctx;
  const defaults = PACKET_FLOW_INPUTS.defaults();
  const data: PacketFlowRenderData = { ...defaults, ...(ctx.data ?? {}) };
  const t = timeline.seconds;
  const d = ctx.director({
    enter: "0.7s",
    flow: `${Math.max(1.5, timeline.durationSeconds - 1.25)}s`,
    outro: "0.55s",
  });

  const enterP = d.in("enter");
  const evalState = resolveClusterState(data, t);
  const v = evalState.values;

  const load = clamp(data.load, 0, 1);
  const rerouteMix = clamp(v.rerouteMix ?? 0, 0, 1);
  const alertGlow = clamp(v.alertGlow ?? 0.1, 0, 1);
  const packetSpeed = (v.packetSpeed ?? 0.45) * (0.65 + load * 0.85);
  const latencyMs = Math.round((v.latencyMs ?? 14) * (0.85 + load * 0.45));

  const isPortrait = height > width * 1.15;
  const isSquare = !isPortrait && Math.abs(width - height) < 120;
  const safe = getSafeBox(width, height, "broadcast");

  const vbW = 680;
  const vbH = 360;
  const diagMaxW = isPortrait ? safe.width * 0.98 : isSquare ? safe.width * 0.92 : safe.width * 0.84;
  const diagMaxH = isPortrait ? safe.height * 0.36 : isSquare ? safe.height * 0.46 : safe.height * 0.56;
  const scale = Math.min(diagMaxW / vbW, diagMaxH / vbH);
  const diagW = Math.round(vbW * scale);
  const diagH = Math.round(vbH * scale);
  const diagX = Math.round((width - diagW) / 2);
  const diagY = Math.round(
    isPortrait
      ? safe.y + safe.height * 0.3
      : isSquare
        ? safe.y + safe.height * 0.28
        : safe.y + (safe.height - diagH) * 0.56,
  );

  // Morph active traffic spine between primary route and failover bypass curve.
  const activeSpineD = morphPath(ROUTE_PRIMARY, ROUTE_FAILOVER, rerouteMix);

  // Continuous trim offsets for packet streams (paused gently on reduced-motion).
  const flowPhase = reducedMotion ? 0.15 : (t * packetSpeed) % 1;
  const secondaryPhase = reducedMotion ? 0.55 : (t * packetSpeed + 0.5) % 1;
  const pulseLen = clamp(0.14 + load * 0.16, 0.12, 0.34);

  const primaryColor = mix("#10B981", "#F43F5E", alertGlow);
  const failoverColor = mix("#334155", "#38BDF8", clamp(0.35 + rerouteMix * 0.65, 0, 1));
  const spineColor = mix(primaryColor, "#38BDF8", rerouteMix);
  const routerColor = mix("#10B981", "#F59E0B", alertGlow * 0.7);

  // Build individually measurable node subtrees for exact spatial layout.
  const edgeWestGroup = vector.group(
    {
      id: "edge-west",
      entity: "edge-west",
      sourceRef: `${TOPOLOGY_SOURCE}:200`,
      semantic: { origin: { file: TOPOLOGY_SOURCE, line: 200, blockId: "edgeWestGroup" } },
    },
    vector.circle({ cx: 92, cy: 184, r: 42, fill: "#38BDF8", opacity: 0.16 + load * 0.14, feather: 14 }),
    vector.rect({ x: 52, y: 148, width: 80, height: 72, rx: 16, fill: "#0F172A", stroke: "#38BDF8", strokeWidth: 2.5 }),
    vector.circle({ cx: 92, cy: 184, r: 10, fill: "#38BDF8" }),
  );

  const routerCoreGroup = vector.group(
    {
      id: "router-core",
      entity: "router-core",
      sourceRef: `${TOPOLOGY_SOURCE}:213`,
      semantic: { origin: { file: TOPOLOGY_SOURCE, line: 213, blockId: "routerCoreGroup" } },
    },
    vector.circle({ cx: 276, cy: 184, r: 48, fill: routerColor, opacity: 0.2 + alertGlow * 0.18, feather: 18 }),
    vector.rect({ x: 234, y: 142, width: 84, height: 84, rx: 20, fill: "#0F172A", stroke: routerColor, strokeWidth: 3 }),
    vector.path({
      d: "M 258 184 L 294 184 M 276 166 L 276 202",
      fill: "none",
      stroke: routerColor,
      strokeWidth: 3,
      strokeLinecap: "round",
    }),
  );

  const primaryDbGroup = vector.group(
    {
      id: "primary-db",
      entity: "primary-db",
      sourceRef: `${TOPOLOGY_SOURCE}:233`,
      semantic: { origin: { file: TOPOLOGY_SOURCE, line: 233, blockId: "primaryDbGroup" } },
    },
    vector.circle({ cx: 576, cy: 254, r: 46, fill: primaryColor, opacity: 0.2 + alertGlow * 0.34, feather: Math.round(14 + alertGlow * 14) }),
    vector.rect({ x: 534, y: 218, width: 84, height: 72, rx: 16, fill: "#0F172A", stroke: primaryColor, strokeWidth: 2.6 }),
    vector.circle({ cx: 576, cy: 254, r: 11, fill: primaryColor }),
  );

  const failoverEastGroup = vector.group(
    {
      id: "failover-east",
      entity: "failover-east",
      sourceRef: `${TOPOLOGY_SOURCE}:246`,
      semantic: { origin: { file: TOPOLOGY_SOURCE, line: 246, blockId: "failoverEastGroup" } },
    },
    vector.circle({ cx: 576, cy: 106, r: 46, fill: "#38BDF8", opacity: 0.14 + rerouteMix * 0.3, feather: Math.round(12 + rerouteMix * 14) }),
    vector.rect({ x: 534, y: 70, width: 84, height: 72, rx: 16, fill: "#0F172A", stroke: failoverColor, strokeWidth: 2.6 }),
    vector.circle({ cx: 576, cy: 106, r: 11, fill: failoverColor }),
  );

  const toStage = (
    node: MediaElement,
    id: string,
    fallback: { x: number; y: number; width: number; height: number },
  ): SpatialObstacle => {
    const b = measureVectorBounds(node, { width: vbW, height: vbH });
    return b
      ? { id, x: diagX + b.x * scale, y: diagY + b.y * scale, width: b.width * scale, height: b.height * scale }
      : { id, ...fallback };
  };

  const edgeBox = toStage(edgeWestGroup, "edge-west", { x: diagX + 50 * scale, y: diagY + 145 * scale, width: 84 * scale, height: 78 * scale });
  const routerBox = toStage(routerCoreGroup, "router-core", { x: diagX + 230 * scale, y: diagY + 140 * scale, width: 92 * scale, height: 92 * scale });
  const primaryBox = toStage(primaryDbGroup, "primary-db", { x: diagX + 530 * scale, y: diagY + 215 * scale, width: 92 * scale, height: 78 * scale });
  const failoverBox = toStage(failoverEastGroup, "failover-east", { x: diagX + 530 * scale, y: diagY + 68 * scale, width: 92 * scale, height: 78 * scale });

  const headerW = Math.min(safe.width, isPortrait ? 540 : 620);
  const headerH = isPortrait ? 114 : 96;
  const headerObstacle: SpatialObstacle = {
    id: "packet-header",
    x: safe.x,
    y: safe.y,
    width: headerW,
    height: headerH,
  };

  const pillW = isPortrait ? 250 : 212;
  const pillH = 68;

  const layout = resolveSpatialLayout(
    [
      {
        id: "ingress-pill",
        width: pillW,
        height: pillH,
        anchor: edgeBox,
        prefer: isPortrait ? ["bottom", "top", "right"] : ["bottom", "top", "left"],
        gap: 16,
        priority: 3,
      },
      {
        id: "failover-pill",
        width: pillW,
        height: pillH,
        anchor: failoverBox,
        prefer: ["top", "left", "right", "bottom"],
        gap: 14,
        priority: 2,
      },
      {
        id: "primary-pill",
        width: pillW,
        height: pillH,
        anchor: primaryBox,
        prefer: ["bottom", "left", "right", "top"],
        gap: 14,
        priority: 1,
      },
    ],
    {
      bounds: safe,
      obstacles: [headerObstacle, edgeBox, routerBox, primaryBox, failoverBox],
      padding: 12,
    },
  );

  const ingressPill = layout.byId["ingress-pill"]!;
  const failoverPill = layout.byId["failover-pill"]!;
  const primaryPill = layout.byId["primary-pill"]!;

  const diagramVector = Vector(
    {
      id: "packet-topology-vector",
      x: diagX,
      y: diagY,
      width: diagW,
      height: diagH,
      viewBox: { x: 0, y: 0, width: vbW, height: vbH },
    },
    // Ghost topology rails
    vector.path({ d: INGRESS_PATH, fill: "none", stroke: "#1E293B", strokeWidth: 4, strokeLinecap: "round" }),
    vector.path({ d: ROUTE_PRIMARY, fill: "none", stroke: "#1E293B", strokeWidth: 4, strokeLinecap: "round" }),
    vector.path({ d: ROUTE_FAILOVER, fill: "none", stroke: "#1E293B", strokeWidth: 4, strokeLinecap: "round" }),
    // Morphed active spine rail
    vector.path({
      id: "active-spine-rail",
      entity: "active-spine",
      sourceRef: `${TOPOLOGY_SOURCE}:342`,
      semantic: { origin: { file: TOPOLOGY_SOURCE, line: 342, blockId: "activeSpineRail" } },
      d: activeSpineD,
      fill: "none",
      stroke: spineColor,
      strokeWidth: 4.5,
      strokeLinecap: "round",
      opacity: 0.34,
    }),
    // Animated ingress packet streams (trimStart / trimEnd / trimOffset)
    vector.path({
      d: INGRESS_PATH,
      fill: "none",
      stroke: "#38BDF8",
      strokeWidth: 5,
      strokeLinecap: "round",
      trimStart: 0,
      trimEnd: pulseLen,
      trimOffset: flowPhase,
    }),
    vector.path({
      d: INGRESS_PATH,
      fill: "none",
      stroke: "#7DD3FC",
      strokeWidth: 3.5,
      strokeLinecap: "round",
      trimStart: 0,
      trimEnd: pulseLen * 0.75,
      trimOffset: secondaryPhase,
    }),
    // Animated spine packet streams along the morphed primary<->failover curve
    vector.path({
      id: "packet-stream-primary",
      entity: "packet-stream",
      sourceRef: `${TOPOLOGY_SOURCE}:376`,
      semantic: { origin: { file: TOPOLOGY_SOURCE, line: 376, blockId: "packetStream" } },
      d: activeSpineD,
      fill: "none",
      stroke: spineColor,
      strokeWidth: 6,
      strokeLinecap: "round",
      trimStart: 0,
      trimEnd: pulseLen,
      trimOffset: flowPhase,
    }),
    vector.path({
      d: activeSpineD,
      fill: "none",
      stroke: "#F8FAFC",
      strokeWidth: 3,
      strokeLinecap: "round",
      opacity: 0.85,
      trimStart: 0,
      trimEnd: pulseLen * 0.45,
      trimOffset: secondaryPhase,
    }),
    edgeWestGroup,
    routerCoreGroup,
    failoverEastGroup,
    primaryDbGroup,
  );

  const renderPill = (
    id: string,
    rect: { x: number; y: number; width: number; height: number },
    label: string,
    metric: string,
    tone: string,
    line: number,
  ) =>
    Frame(
      {
        id,
        entity: id,
        sourceRef: `${TOPOLOGY_SOURCE}:${line}`,
        semantic: { origin: { file: TOPOLOGY_SOURCE, line, blockId: id } },
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        fill: "rgba(15, 23, 42, 0.86)",
        style: { border: `1.5px solid ${mix("#334155", tone, 0.55)}` },
        radius: 12,
        opacity: enterP,
      },
      Stack(
        { width: "fill", height: "fill", direction: "column", justify: "center", gap: 3, pad: { x: 14, y: 8 } },
        Text(
          {
            size: 11,
            weight: 600,
            color: tone,
            fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
            letterSpacing: 1.1,
          },
          label,
        ),
        Text(
          {
            size: 16,
            weight: 700,
            color: "#F8FAFC",
            fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
            tabularNums: true,
            maxWidth: Math.round(rect.width - 28),
          },
          metric,
        ),
      ),
    );

  const statusTone =
    evalState.state === "degraded"
      ? "#F43F5E"
      : evalState.state === "rerouting"
        ? "#38BDF8"
        : "#10B981";

  return Frame(
    {
      id: "packet-flow-stage",
      width,
      height,
      fill: "#070B14",
    },
    Fill({
      gradient: {
        kind: "linear",
        angle: 155,
        stops: ["#070B14 0%", "#0D1526 55%", "#111C33 100%"],
      },
    }),
    Frame(
      {
        id: "packet-header",
        entity: "packet-header",
        sourceRef: `${TOPOLOGY_SOURCE}:466`,
        semantic: { origin: { file: TOPOLOGY_SOURCE, line: 466, blockId: "packetHeader" } },
        x: safe.x,
        y: safe.y,
        width: headerW,
        height: headerH,
        opacity: enterP,
      },
      Stack(
        { width: "fill", height: "fill", direction: "column", gap: 6 },
        Text(
          {
            size: 12,
            weight: 600,
            color: statusTone,
            fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
            letterSpacing: 1.6,
          },
          `EDGE ROUTER · ${evalState.state.toUpperCase()} · ${latencyMs}ms P95`,
        ),
        Text(
          {
            size: isPortrait ? 32 : 36,
            weight: 700,
            color: "#F8FAFC",
            fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
          },
          "Adaptive Packet Failover",
        ),
        Text(
          {
            size: 14,
            weight: 500,
            color: "#94A3B8",
            fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
          },
          `Region ${data.region} · click primary node to inject spike · zero-overlap layout`,
        ),
      ),
    ),
    diagramVector,
    ...(data.showLatency
      ? [
          renderPill(
            "ingress-pill",
            ingressPill,
            `INGRESS · ${data.region.toUpperCase()}`,
            `${Math.round(load * 120 + 24)}k req/s`,
            "#38BDF8",
            516,
          ),
          renderPill(
            "failover-pill",
            failoverPill,
            "FAILOVER EAST",
            rerouteMix > 0.45 ? `ACTIVE · ${latencyMs}ms` : "STANDBY · 19ms",
            failoverColor,
            524,
          ),
          renderPill(
            "primary-pill",
            primaryPill,
            "PRIMARY DB",
            evalState.state === "degraded" ? `SPIKE · ${latencyMs}ms` : `NOMINAL · ${Math.max(12, Math.round(latencyMs * 0.65))}ms`,
            primaryColor,
            532,
          ),
        ]
      : []),
  );
}
