# Motion Craft — choreography, timing, easing, and animation vocabulary

Deep reference for `skills/animator/SKILL.md`. Sources: Emil Kowalski's design
engineering & choreography principles, Apple spring physics, Disney's 12
principles (applied to motion graphics), Material Design, and IBM Carbon.

## The principles that matter for motion graphics

1. **Slow in / slow out (easing).** Nothing physical moves linearly; linear
   positional motion reads as mechanical.
2. **Staging & Hierarchy.** Motion's job is to guide the eye to the `Lead`.
   Minimize or remove motion on everything else.
3. **Timing = weight and emotion.** Duration IS perceived mass. Heavy panels
   settle slower; small pills snap.
4. **Follow-through & overlapping action.** Elements in a group never all
   arrive together like a metronome. Lead moves first, Support overlaps, accents
   land with the Lead (`d.landWith`).
5. **Anticipation.** A small counter-move (`anticipation()`) prepares a major
   move — 10–20% of magnitude and duration. Use once per focal beat at most.
6. **Secondary action.** Subordinate motion that reinforces the primary —
   shadow lift, subtle blur mask, or `squashStretch()` on impact.
7. **Exaggeration & arcs.** Long visible trajectories should curve (`arc()`),
   not cut in rigid straight lines.

Squash-and-stretch and elastic bounce belong to playful/editorial emphasis only,
never to functional UI.

## Choreography workflow: Cast & Relate

Before picking curves or milliseconds, list every moving element and assign a
**role** and a **relationship**:

### 1. Cast (`d.cast`)

- **Lead** (`d.cast("lead", opts)`): One focal element per beat. Moves first,
  travels farthest, stays longest.
- **Support** (`d.cast("support", opts)`): Subtitle, CTA, supporting cards.
  Shorter travel, overlaps Lead.
- **Decoration** (`d.cast("decoration", opts)`): Badges, hairlines, ambient
  shapes. Fade only (`fromOpacity: 0`, zero x/y/scale travel), or stay static.
- **Static** (`d.cast("static")` or no `motion`): Containers whose children
  animate, background floors, grid chrome.

**One entrance per container:** If a `Frame` or `Stack` slides or scales in, its
children are already there — **do not** also stagger the children inside
(`DOUBLE_ENTRANCE`).

### 2. Relate (`d.with` / `d.after` / `d.landWith` / Carry)

| Relationship | When to choose | SuperImg API |
| --- | --- | --- |
| **Together** | Same visual object or shared moment; order adds delay with no meaning | `d.with(lead, opts)` |
| **Overlap** | Order carries reading/causal meaning and both can share the frame | `d.after(lead, { overlap: "0.2s", ... })` |
| **Sequence** | Overlap would collide, pass through, or overwhelm | `d.after(lead, opts)` (zero overlap) |
| **Land with** | Accents/badges that finish settling right as the Lead lands | `d.landWith(lead, opts)` |
| **Carry** | Animate the parent `Frame`/`Stack` so children travel together | `Frame({ motion: lead }, ...children)` |

## Passive Video vs. Interactive & Driven UI

| Rule | Passive Video (`video()`) | Interactive / Driven (`defineInteractive`, `InteractivePlayer`, `drive`) |
| --- | --- | --- |
| **Duration** | 200–700ms functional; 500–1000ms expressive emphasis | **< 300ms** for UI transitions (modals/drawers/toasts ≤ 500ms) |
| **Frequency gate** | Viewed once or looped intentionally | Never animate keyboard shortcuts or 100+×/day toggles; skip stagger on repeat lists |
| **Interruption** | Deterministic frame-pure timeline | Must reverse/retarget cleanly (springs or monotonic `drive` progress) |
| **Reduced motion** | Optional; `director` collapses on `ctx.reducedMotion` | **Required:** rely on `director` auto-collapse and guard custom transforms with `ctx.reducedMotion` |

## Duration in depth

- **Exits ~25% faster than enters.** Leaving slowly reads as reluctance.
  `exitPath: "return" | "continue" | "fade"` controls exit geometry while
  keeping exit curves accelerating (`easeIn*`).
- **Sub-linear distance scaling:** 2× travel gets ~1.3× duration so perceived
  speed stays constant.
- **Implicit tempo:** Quantize beat changes to a steady pulse (e.g., 500ms grid
  at 120bpm) and vary scene lengths (3–8s standard, 1.5–4s social).

## Easing, UI curves & Apple springs

| Curve / Spec | Import / Usage | When it earns its place |
| --- | --- | --- |
| `easeOutCubic` | `@foxworth/superimg/stdlib` | Default enter — natural deceleration |
| `easeOutUi` | `@foxworth/superimg/stdlib` | Strong custom UI ease-out (`cubicBezier(0.23, 1, 0.32, 1)`) — crisp, responsive |
| `easeInOutUi` | `@foxworth/superimg/stdlib` | Strong on-screen reposition/morph (`cubicBezier(0.77, 0, 0.175, 1)`) |
| `easeDrawer` | `@foxworth/superimg/stdlib` | Sheet / drawer travel (`cubicBezier(0.32, 0.72, 0, 1)`) |
| `easeMaterial` | `@foxworth/superimg/stdlib` | Material standard curve for cards and surface elevation |
| `cubicBezier(x1, y1, x2, y2)` | `@foxworth/superimg/stdlib` | Custom Bézier curve when a brand spec calls for exact control points |
| `easeInCubic` | `@foxworth/superimg/stdlib` | Default exit — **never use `easeIn*` on enter** (`EASE_IN_ON_ENTER`) or `easeOut*` on exit (`EASE_OUT_ON_EXIT`) |
| `linear` | `@foxworth/superimg/stdlib` | Continuous loops, rotations, marquees, progress bars only |

### Apple duration + bounce springs & boundary physics

```ts
import { spring, rubberband, projectMomentum } from "@foxworth/superimg/stdlib";

// Apple-style perceptual spring inside director
const card = d.enter("pop", {
  origin: "bottom left",
  easing: { duration: 0.55, bounce: 0.2 },
});

// Direct spring sampling in seconds
const val = spring.at(ctx.timeline.seconds, { duration: 0.55, bounce: 0.2 });
const vel = spring.velocityAt(ctx.timeline.seconds, { duration: 0.55, bounce: 0.2 });
const phys = spring.fromDurationBounce({ duration: 0.55, bounce: 0.2 });

// Overscroll damping and flick momentum projection
const damped = rubberband(overscrollPx, maxPullPx);
const targetX = projectMomentum(velocityPxPerSec, 0.998);
```

- Keep `bounce` subtle (`0.1–0.3`) when used; use `0` for calm/editorial/premium
  tones (`tone: "premium" | "editorial" | "apple"`).
- Prefer named springs (`"gentle"`, `"snappy"`, `"fluid"`, `"playful"`, `"wobbly"`)
  or `{ duration, bounce }` over raw stiffness/damping guesses.

## Animation Vocabulary → SuperImg API

| Vocabulary Term | SuperImg API | Notes |
| --- | --- | --- |
| **Fade / Rise / Slide** | `d.enter("fade" \| "rise" \| "slide", opts)` | Standard directional entrances |
| **Scale in** | `d.enter("scale", { scale: 0.92, origin })` | Starts `>= 0.9` + opacity — never `0` |
| **Pop in** | `d.enter("pop", { origin, easing: { duration: 0.5, bounce: 0.25 } })` | Crisp micro-overshoot entrance |
| **Materialize** | `d.enter("materialize", { blur: 8 })` | Opacity + subtle scale + `<= 20px` blur |
| **Clip reveal** | `d.enter("reveal", { clip: { from: "left" } })` | Directional inset wipe without layout shift |
| **Stagger wave** | `stagger.wave(items, p, { windowSeconds, eachMs, capMs, maxStaggered })` | Non-uniform wave; late items group together |
| **Blur crossfade** | `transitions.blurCrossfade(dur)` | Scene crossfade with subtle blur bridge |
| **Scene wipe / directional / materialize** | `transitions.wipe`, `transitions.directional`, `transitions.materialize` | From `@foxworth/superimg/compose` |
| **Origin-aware transform** | `Frame({ origin: "bottom left", motion })` | Popovers scale from trigger; modals stay centered |
| **Number ticker** | `numberTicker(0, 1287, p)` + `Text({ tabularNums: true })` | Zero horizontal width jitter |
| **Text morph** | `textMorph(fromText, toText, p)` | Smooth label / metric swap |
| **Rect interpolation** | `interpolateRect(fromRect, toRect, p)` | Shared-element geometry transition |
| **Compose motions** | `composeMotion(entrance, ambient)` | Additive composition of phase + ambient motion |
| **Ambient loops** | `float()`, `pulse()`, `orbit()`, `shimmer()` | Run on `ctx.timeline.seconds` in hold phase |
| **Impact & trajectory** | `anticipation()`, `squashStretch()`, `arc()`, `shake()` | Expressive physics & error feedback |

## Recipes

### Choreographed hero with Cast, Relate & Tabular Ticker

```ts
import { Frame, Stack, Text } from "@foxworth/superimg";
import { numberTicker, stagger } from "@foxworth/superimg/stdlib";

// Inside render(ctx):
const d = ctx.director({ enter: "1.1s", hold: "2.2s", exit: "0.7s" }, { tone: "editorial" });
const lead = d.cast("lead", { id: "hero", y: 28 });
const sub = d.after(lead, { overlap: "0.25s", y: 16 });
const pill = d.landWith(lead, { id: "pill", scale: 0.94, origin: "bottom left" });
const count = numberTicker(0, 4280, d.in("enter", { ease: "easeOutUi" }), { decimals: 0 });
const wave = stagger.wave(["A", "B", "C"], d.in("enter"), {
  windowSeconds: 1.1,
  eachMs: 55,
  capMs: 360,
  from: "start",
});

return Stack(
  { id: "hero-col", gap: 16 },
  Frame({ id: "pill-wrap", origin: "bottom left", motion: pill }, Text("LIVE")),
  Text({ id: "headline", motion: lead }, "Choreographed Motion"),
  Text({ id: "subhead", motion: sub }, "Lead, support, and wave timing"),
  Text({ id: "metric", tabularNums: true }, count.formatted),
);
```

### Ambient motion composed onto an entrance

```ts
import { Frame, Text } from "@foxworth/superimg";
import { composeMotion, float } from "@foxworth/superimg/stdlib";

// Inside render(ctx):
const d = ctx.director({ enter: "0.6s", hold: "3.4s", exit: "0.5s" });
const enter = d.enter("materialize", { id: "card", blur: 6 });
const hover = float(ctx.timeline.seconds, { amplitude: 8, period: "2.8s" });
const cardMotion = composeMotion(enter, hover);

return Frame({ id: "floating-card", motion: cardMotion }, Text("Floating"));
```

### Expressive arc + squash & stretch

```ts
import { Frame } from "@foxworth/superimg";
import { arc, composeMotion, squashStretch } from "@foxworth/superimg/stdlib";

// Inside render(ctx):
const d = ctx.director({ enter: "0.8s", hold: "2.6s", exit: "0.6s" }, { tone: "playful" });
const p = d.in("enter", { ease: "easeOutUi" });
const path = arc({ x: -120, y: 40 }, { x: 0, y: 0 }, p, { bend: -90 });
const impact = squashStretch(Math.sin(p * Math.PI) * 600, { maxAmount: 0.16, axis: "y" });
const puckMotion = composeMotion(path, impact);
```

### Stagger wave deep-dive

- `stagger.wave(items, progress, { windowSeconds, eachMs, capMs, from, maxStaggered })`
  automatically shapes non-uniform delays and caps long lists so trailing
  items arrive together instead of dribbling in one by one.
- `stagger.ms(items, progress, { windowSeconds, eachMs, capMs, delayEase })`
  lets you specify an easing curve across the stagger delays themselves
  (shrinking gaps feel organic; equal gaps feel mechanical).
- Overlap requirement: each item's own animation must be **3–5× longer than the
  stagger interval** (e.g., 400ms enter with 50ms gaps).

## Weight & settle

An element must never stop dead at max velocity. Every move ends in one of:

1. A deceleration tail (`easeOutUi`, `easeOutCubic`, `easeOutExpo`).
2. A soft spring settle (`{ duration: 0.55, bounce: 0.2 }`, entrances only).
3. A landing with follow-through (`d.landWith(lead, ...)` so an accent or metric
   settles right as the Lead arrives).
