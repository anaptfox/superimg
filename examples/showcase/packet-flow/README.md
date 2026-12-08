# Packet Flow — Interactive Systems Explainer & Multi-Aspect Launch Reel

An interactive network-routing & failover explainer that proves one authored program compiles cleanly into both a live scrollytelling/click-to-poke diagram and multi-aspect (`16:9`, `1:1`, `9:16`) deterministic video:

- **Typed ViewModel (`defineInputs()`):** `load` (`number`), `failover` (`boolean`), `region` (`enum`), `showLatency` (`boolean`), plus `injectSpike` & `recover` (`trigger`).
- **Failover State Machine (`defineStateMachine()`):** `healthy ↔ degraded ↔ rerouting ↔ recovered` using Apple perceptual springs (`{ duration, bounce }`).
- **Live Packet Streams & Reroute Morph:** Animated packet pulses via `vector.path({ trimStart, trimEnd, trimOffset })`, soft status halos via `feather`, and primary ↔ failover curve transition via `morphPath()`.
- **Multi-Aspect Spatial Proof:** `measureVectorBounds()` + `resolveSpatialLayout()` inside `getSafeBox()` guaranteeing zero overlap and zero edge clipping across `16:9`, `1:1`, and `9:16`.

## Commands

```bash
just cli check examples/showcase/packet-flow/packet-flow.media.ts --craft --target native
just cli inspect examples/showcase/packet-flow/packet-flow.media.ts --for 1080x1920 --review
pnpm exec tsx examples/showcase/packet-flow/verify.ts
```
