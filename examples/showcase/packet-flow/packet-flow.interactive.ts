//! Packet Flow — Live `defineInteractive()` experience + scripted `recordPath()` walkthrough.

import {
  defineInteractive,
  recordPath,
  type InteractivePathKeyframe,
} from "@foxworth/superimg/interactive";
import {
  NETWORK_STATE_MACHINE,
  PACKET_FLOW_INPUTS,
  renderPacketFlow,
  type PacketFlowRenderData,
} from "./topology.js";

export const packetFlowInteractive = defineInteractive<PacketFlowRenderData>({
  size: { width: 1280, height: 720 },
  sample: PACKET_FLOW_INPUTS.defaults(),
  guide: {
    id: "packet-flow-guide",
    steps: [
      {
        id: "steady-state",
        label: "Healthy Primary",
        note: "Steady ingress traffic streaming directly to primary-db",
        duration: "2s",
        scene: {},
        data: { load: 0.38, failover: false, region: "us-west" },
      },
      {
        id: "latency-spike",
        label: "Primary Spike",
        note: "Traffic surge degrades primary-db and raises feathered alert halo",
        duration: "2s",
        scene: {},
        data: { load: 0.85, failover: false, region: "us-west" },
      },
      {
        id: "auto-reroute",
        label: "Failover Morph",
        note: "Active route curve morphs seamlessly to failover-east",
        duration: "2s",
        scene: {},
        data: { load: 0.72, failover: true, region: "eu-central" },
      },
      {
        id: "recovered",
        label: "Recovered",
        note: "Cluster stabilizes with low latency across regions",
        duration: "2s",
        scene: {},
        data: { load: 0.45, failover: false, region: "us-west" },
      },
    ],
  },
  render(ctx) {
    return renderPacketFlow(ctx);
  },
});

export const PACKET_FLOW_KEYFRAMES: readonly InteractivePathKeyframe<PacketFlowRenderData>[] = [
  { atSeconds: 0.0, data: { load: 0.38, region: "us-west", showLatency: true } },
  { atSeconds: 1.6, trigger: "spike", data: { load: 0.86 } },
  { atSeconds: 3.1, trigger: "reroute", data: { load: 0.74, region: "eu-central" } },
  { atSeconds: 5.0, trigger: "stabilize", data: { load: 0.55 } },
  { atSeconds: 6.7, trigger: "recover", data: { load: 0.42, region: "us-west" } },
];

export const recordedPacketFlowVideo = recordPath(
  packetFlowInteractive,
  PACKET_FLOW_KEYFRAMES,
  {
    stateMachine: NETWORK_STATE_MACHINE,
    durationSeconds: 8,
    fps: 30,
  },
);

export default packetFlowInteractive;
