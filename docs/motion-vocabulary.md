# Motion Vocabulary

Copy-ready map from standard animation vocabulary to SuperImg's `@foxworth/superimg`, `@foxworth/superimg/stdlib`, `@foxworth/superimg/compose`, and `ctx.director()` APIs.

## Quick Reference

| Vocabulary Term | SuperImg API (1–3 lines) |
| --- | --- |
| **Director tone** | `const d = ctx.director({ enter: "1s", hold: "2s", exit: "0.7s" }, { tone: "editorial" });` |
| **Cast roles** | `const lead = d.cast("lead", { id: "hero", y: 28 });` (`"lead" \| "support" \| "decoration" \| "static"`) |
| **Relate: together** | `const tag = d.with(lead, { id: "tag", y: 12 });` |
| **Relate: overlap / sequence** | `const sub = d.after(lead, { overlap: "0.2s", y: 16 });` |
| **Relate: land with** | `const cta = d.landWith(lead, { id: "cta", scale: 0.94 });` |
| **Fade / Rise / Slide / Scale** | `d.enter("rise", { id: "card", y: 24 })` (`"fade" \| "rise" \| "slide" \| "scale"`) |
| **Pop in** | `d.enter("pop", { id: "badge", origin: "bottom left", easing: { duration: 0.5, bounce: 0.24 } })` |
| **Materialize** | `d.enter("materialize", { id: "panel", blur: 8 })` |
| **Clip reveal** | `d.enter("reveal", { id: "media", clip: { from: "left" } })` |
| **Origin-aware transform** | `Frame({ id: "card", origin: "bottom left", motion: popMotion }, ...)` |
| **3D tilt / perspective** | `d.motion({ id: "card", rotateX: 8, rotateY: -6, perspective: 900, skewX: 2, scaleX: 0.96, scaleY: 0.96 })` |
| **Exit path** | `d.motion({ id: "toast", y: 24, exitPath: "return" })` (`"return" \| "continue" \| "fade"`) |
| **Stagger wave** | `stagger.wave(items, d.in("enter"), { windowSeconds: 1.1, eachMs: 55, capMs: 360, from: "start", maxStaggered: 6 })` |
| **Stagger with delay easing** | `stagger.ms(items, d.in("enter"), { windowSeconds: 1.0, eachMs: 50, capMs: 400, delayEase: "easeOutCubic" })` |
| **UI easing curves** | `easeOutUi`, `easeInOutUi`, `easeDrawer`, `easeMaterial`, `cubicBezier(0.23, 1, 0.32, 1)` |
| **Apple spring** | `spring.at(ctx.timeline.seconds, { duration: 0.55, bounce: 0.2 })` |
| **Boundary physics** | `rubberband(overscroll, maxPull)` / `projectMomentum(velocity, 0.998)` |
| **Number ticker + tabular nums** | `Text({ tabularNums: true }, numberTicker(0, 4280, p, { decimals: 0 }).formatted)` |
| **Text morph & rect lerp** | `textMorph(fromLabel, toLabel, p)` / `interpolateRect(fromRect, toRect, p)` |
| **Ambient loops** | `float(sec, { amplitude: 8 })`, `pulse(sec)`, `orbit(sec, { rx: 48, ry: 48 })`, `shimmer(sec)` |
| **Impact & path polish** | `anticipation(p)`, `squashStretch(velocity)`, `arc(from, to, p, { bend: -60 })`, `shake(p)` |
| **Compose motions** | `composeMotion(enterMotion, ambientMotion)` |
| **Scene transitions** | `transitions.blurCrossfade("0.4s")`, `transitions.wipe`, `transitions.directional`, `transitions.materialize` |
| **Reduced motion** | `ctx.reducedMotion` (auto-collapses `ctx.director()` motion to opacity-only) |

---

## Choreography: Tones, Cast & Relate

```ts
import { Frame, Stack, Text, video } from "@foxworth/superimg";

export default video({
  duration: "4s",
  render(ctx) {
    // Tones: "premium" | "playful" | "broadcast" | "social" | "editorial" | "apple"
    const d = ctx.director({ enter: "1.1s", hold: "2.2s", exit: "0.7s" }, { tone: "editorial" });

    const lead = d.cast("lead", { id: "hero", y: 28 });
    const badge = d.with(lead, { id: "badge" });
    const sub = d.after(lead, { overlap: "0.25s", y: 16 });
    const pill = d.landWith(lead, { id: "pill", scale: 0.94, origin: "bottom left" });
    const frameDecor = d.cast("decoration", { id: "rule" });

    return Stack(
      { id: "scene", gap: 16 },
      Frame({ id: "pill-box", origin: "bottom left", motion: pill }, Text("NEW")),
      Text({ id: "hero", motion: lead }, "Cast and Relate"),
      Text({ id: "badge", motion: badge }, "Together"),
      Text({ id: "sub", motion: sub }, "Overlapping support copy"),
      Frame({ id: "rule", width: 120, height: 2, fill: "#38bdf8", motion: frameDecor }),
    );
  },
});
```

## Entrances, Exits, Origin & 3D Transform Options

`d.enter(preset, opts)` supports `"fade"`, `"rise"`, `"slide"`, `"scale"`, `"pop"`, `"materialize"`, and `"reveal"`:

```ts
// Pop from trigger corner (never scale: 0)
const popover = d.enter("pop", { id: "popover", origin: "top right", easing: { duration: 0.5, bounce: 0.22 } });

// Materialize with soft blur bridge (keep blur <= 20px)
const card = d.enter("materialize", { id: "card", blur: 8, exitPath: "fade" });

// Directional clip-path reveal
const banner = d.enter("reveal", { id: "banner", clip: { from: "left" }, exitPath: "return" });

// Non-uniform scale, skew, and 3D tilt
const tilted = d.motion({
  id: "tilted",
  scaleX: 0.95,
  scaleY: 0.98,
  skewX: 2,
  skewY: 0,
  rotateX: 8,
  rotateY: -6,
  perspective: 900,
  exitPath: "continue",
});
```

Set `origin` directly on `Frame({ origin: "bottom left", ... })` or `Stack({ origin: "center", ... })` when the container itself owns the anchor point.

## UI Curves, Apple Springs & Boundary Physics

```ts
import {
  cubicBezier,
  easeDrawer,
  easeInOutUi,
  easeMaterial,
  easeOutUi,
  projectMomentum,
  rubberband,
  spring,
} from "@foxworth/superimg/stdlib";

const customCurve = cubicBezier(0.22, 1, 0.36, 1);
const uiOut = easeOutUi(p);
const uiMove = easeInOutUi(p);
const drawer = easeDrawer(p);
const surface = easeMaterial(p);

// Apple duration + bounce spring sampling
const scale = 0.92 + 0.08 * spring.at(sec, { duration: 0.55, bounce: 0.22 });
const speed = spring.velocityAt(sec, { duration: 0.55, bounce: 0.22 });
const { stiffness, damping, mass } = spring.fromDurationBounce({ duration: 0.55, bounce: 0.22 });

// Overscroll damping & momentum projection for driven/interactive gestures
const pull = rubberband(overscrollPx, 160);
const restX = projectMomentum(velocityPxPerSec, 0.998);
```

## Stagger Waves

```ts
import { stagger } from "@foxworth/superimg/stdlib";

// Non-uniform wave with late-item grouping via maxStaggered
const wave = stagger.wave(cards, d.in("enter"), {
  windowSeconds: 1.1,
  eachMs: 55,
  capMs: 360,
  from: "start",
  maxStaggered: 5,
});

// Millisecond stagger with custom delay curve
const rows = stagger.ms(items, d.in("enter"), {
  windowSeconds: 1.0,
  eachMs: 45,
  capMs: 400,
  delayEase: "easeOutCubic",
});
```

## Ambient, Impact, Text & Composition Helpers

```ts
import { Text } from "@foxworth/superimg";
import {
  anticipation,
  arc,
  composeMotion,
  float,
  interpolateRect,
  numberTicker,
  orbit,
  pulse,
  shake,
  shimmer,
  squashStretch,
  textMorph,
} from "@foxworth/superimg/stdlib";

// Continuous ambient motion composed onto a director entrance
const enter = d.enter("rise", { id: "orb", y: 20 });
const bob = float(ctx.timeline.seconds, { amplitude: 8, period: "2.8s" });
const combined = composeMotion(enter, bob);

// Subtle emphasis & trajectory helpers
const breathe = pulse(ctx.timeline.seconds, { scale: 0.03, period: "2.4s" });
const sat = orbit(ctx.timeline.seconds, { rx: 44, ry: 44, period: "4s" });
const nudge = shake(p, { amplitude: 8, cycles: 3 });
const windup = anticipation(p, { windup: 0.18, dip: 0.15 });
const bounceShape = squashStretch(speed, { maxAmount: 0.16, axis: "y" });
const trajectory = arc({ x: -120, y: 40 }, { x: 0, y: 0 }, p, { bend: -90 });
const sheen = shimmer(ctx.timeline.seconds);

// Tabular numeral ticker (prevents horizontal jitter)
const metric = numberTicker(0, 1287, d.in("enter", { ease: "easeOutUi" }), { decimals: 0 });
const counter = Text({ id: "metric", tabularNums: true }, metric.formatted);

// Morphing text & shared rect geometry
const label = textMorph("Draft", "Published", d.in("hold"));
const rect = interpolateRect({ x: 40, y: 80, width: 240, height: 120 }, { x: 160, y: 120, width: 640, height: 360 }, p);
```

## Multi-Scene Transitions (`@foxworth/superimg/compose`)

```ts
import { transitions } from "@foxworth/superimg/compose";

const blur = transitions.blurCrossfade("0.45s");
const sweep = transitions.wipe("0.4s", { from: "left", easing: "easeInOutUi" });
const push = transitions.directional("0.45s", { direction: 1 });
const mat = transitions.materialize("0.5s");
```

## Passive Video vs. Interactive & Driven UI

- **Passive video (`video()`):** Expressive emphasis (`500–1000ms` hero settles, `arc()`, `squashStretch()`, `stagger.wave()`) is encouraged when the viewer watches passively.
- **Interactive / driven UI (`defineInteractive`, `InteractivePlayer`, `drive="pointer"` / `"scroll"`):** Follow Emil's frequency gate (never animate 100+×/day actions), keep functional transitions **< 300ms**, avoid staggering repeat lists, stay interruptible, and respect `ctx.reducedMotion`.

## Craft Checks (`superimg check --craft`)

- `SCALE_FROM_ZERO`: Never animate from `scale: 0`; start at `0.9+` with opacity.
- `EASE_IN_ON_ENTER`: Never use `easeIn*` on an entrance.
- `EASE_OUT_ON_EXIT`: Never use `easeOut*` on an exit.
- `UNIFORM_STAGGER`: Replace uniform delays with `stagger.wave()`, `delayEase`, or `d.cast` variation.
- `DOUBLE_ENTRANCE`: Never animate a container's entrance and stagger its children.
- `BLUR_OVER_BUDGET`: Keep `blur <= 20px`.
- `JITTERY_TICKER`: Set `tabularNums: true` on `Text` when animating counters.
- `NO_MOTION_HIERARCHY`: Assign `Lead`, `Support`, and `Decoration` roles.
- `STROBE_VELOCITY`: Keep travel below ~⅓ frame-width per frame at target fps.
- `MISSING_REDUCED_MOTION`: Respect `ctx.reducedMotion` in interactive and driven media.
