# Lantern Fox — Interactive App Mascot & Native Widget

A 100% pure-vector interactive character & widget showcase (`nativePortable: true`) demonstrating every Rive-class SuperImg primitive in one cohesive piece:

- **Typed ViewModel (`defineInputs()` / `input.*`):** `mood` (`enum`), `warmth` (`number`), `wind` (`number`), `showCallouts` (`boolean`), `accent` (`color`), plus `poke` & `pulseLantern` (`trigger`) with TS / Swift / Kotlin codegen via `generateInputBindings()`.
- **Pure Interruptible State Machine (`defineStateMachine()`):** `idle ↔ curious ↔ puffed ↔ cozy` using Apple perceptual springs (`{ duration, bounce }`) and smooth mid-flight retargeting (`poke` at `3.10s` interrupted by `cozy` at `3.28s`).
- **Vector Craft (`trimStart`/`trimEnd`/`trimOffset`, `feather`, `morphPath()`):** Celestial ink constellation orbit, feathered hearth glow (SVG `feGaussianBlur` / Apple `CIGaussianBlur` / Android `BlurMaskFilter`), and arbitrary-path tail & flame morphing.
- **Collision-Free Responsive Callouts:** `measureVectorBounds()` + `resolveSpatialLayout()` inside `getSafeBox()` across `16:9`, `1:1`, and `9:16`.
- **Interactive ↔ Deterministic Video:** Shared pure renderer powering both `defineInteractive()` and `recordPath(..., { stateMachine })`, plus `SIDL` v1 binary `DisplayList` round-trip verification.

## Commands

```bash
# Structural, craft, and native DisplayList portability check
just cli check examples/showcase/lantern-fox/lantern-fox.media.ts --craft --target native

# Multi-aspect review contact sheet (9:16)
just cli inspect examples/showcase/lantern-fox/lantern-fox.media.ts --for 1080x1920 --review

# Run full programmatic verification (verify + recordPath + diffTrajectories + codegen + SIDL binary)
pnpm exec tsx examples/showcase/lantern-fox/verify.ts
```
