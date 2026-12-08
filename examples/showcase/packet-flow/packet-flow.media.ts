//! Packet Flow — Interactive Systems Explainer & Multi-Aspect Launch Reel (`*.media.ts`).
//!
//! Run with:
//!   just cli check examples/showcase/packet-flow/packet-flow.media.ts --craft --target native
//!   just cli inspect examples/showcase/packet-flow/packet-flow.media.ts --for 1080x1920 --review
//!   pnpm exec tsx examples/showcase/packet-flow/verify.ts

import { video } from "@foxworth/superimg";
import {
  NETWORK_STATE_MACHINE,
  PACKET_DEMO_EVENTS,
  PACKET_FLOW_INPUTS,
  renderPacketFlow,
  type PacketFlowRenderData,
} from "./topology.js";

export { NETWORK_STATE_MACHINE, PACKET_DEMO_EVENTS, PACKET_FLOW_INPUTS, renderPacketFlow };
export {
  packetFlowInteractive,
  recordedPacketFlowVideo,
  PACKET_FLOW_KEYFRAMES,
} from "./packet-flow.interactive.js";

export default video<PacketFlowRenderData>({
  inputs: PACKET_FLOW_INPUTS,
  size: { width: 1280, height: 720 },
  fps: 30,
  duration: "8s",
  editions: {
    square: { size: { width: 1080, height: 1080 } },
    portrait: { size: { width: 1080, height: 1920 } },
  },
  render: renderPacketFlow,
});
