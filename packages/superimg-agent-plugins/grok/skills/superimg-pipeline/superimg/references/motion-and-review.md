# Motion Design & Visual Review Reference

Essential choreography, timing, easing, stagger, framing, and review rules for authoring and verifying `*.media.ts` programs.

## Mental Model & Choreography (Cast & Relate)

**Motion is hierarchy.** Whatever moves commands the eye — a small moving subject beats a large static one.

- **Cast every moving element before timing (`d.cast`):**
  - **Lead** (`d.cast("lead", opts)`): One focal element per beat. Moves first, travels farthest, stays longest.
  - **Support** (`d.cast("support", opts)`): Subtitle, CTA, metric cards. Shorter travel, overlaps Lead.
  - **Decoration** (`d.cast("decoration", opts)`): Badges, dividers, ambient accents. Opacity fade only (no travel) or static.
  - **Static** (`d.cast("static")` or omit `motion`): Stage floor and containers whose children stagger.
- **Relate each pair (`d.with` / `d.after` / `d.landWith` / Carry):**
  - **Together (`d.with`):** Elements belong to the same visual object or moment.
  - **Overlap (`d.after(lead, { overlap: "0.2s", ... })`):** Order carries reading/causal meaning and both can share the frame.
  - **Sequence (`d.after(lead, opts)`):** Only when overlap would collide or pass through.
  - **Land with (`d.landWith(lead, opts)`):** Accents/callouts that settle as the Lead arrives.
  - **Carry:** Animate a parent `Frame` or `Stack` so children move together. Never animate a container AND stagger its children (`DOUBLE_ENTRANCE`).
- **Establish → Develop → Resolve:**
  - *Establish* (~15–25%): staged, choreographed entrances teach the layout.
  - *Develop* (~50–70%): held composition doing its job — text gets read, charts/counters land their point.
  - *Resolve* (~15–20%): designed exits, ~25% faster than entrances (`exitPath: "return" | "continue" | "fade"`).
- **Stillness is a tool.** For text/card explainers, budget motion around ⅓ of the beat and hold the rest for reading.

## Passive Video vs. Interactive & Driven UI

- **Passive video (`video()`):** Expressive emphasis (`500–1000ms` hero settles, `100–150ms` wave steps, `arc()`, `squashStretch()`) works because viewers watch once.
- **Interactive / driven UI (`defineInteractive`, `InteractivePlayer`, `drive="pointer"` / `"scroll"`):** Obey the frequency gate (never animate keyboard/100+×-daily actions), keep functional transitions **< 300ms** (modals/drawers/toasts ≤ 500ms), never stagger repeat lists, keep motion interruptible (springs / monotonic progress), and honor `ctx.reducedMotion` (collapses `ctx.director()` motion to opacity-only; guard custom transforms manually).

## Timing Table & Tones

| Motion | Duration |
|--------|----------|
| Micro feedback (opacity flick, small icon, blink) | `100–200ms` |
| Standard element enter (card, text block, badge, shape) | `200–400ms` |
| Element exit | **~25% shorter than its enter** |
| Large/full-frame move, hero reveal, scene transition | `400–700ms` |
| Expressive emphasis (logo draw-on, count-up) | `500–1000ms` |
| Camera travel / character act / process demonstration | Follows demonstrated action; preserve readability |

- **Director tones (`ctx.director(phases, { tone })`):** `"premium"` | `"playful"` | `"broadcast"` | `"social"` | `"editorial"` | `"apple"`.
- Scale duration **sub-linearly** with distance (`2×` travel ≈ `1.3×` time).
- Something visually meaningful should change every **3–5s**. Vary beat durations (`3–8s` standard, `1.5–4s` social).

## Easing Table, Springs & Vocabulary

| Situation | Curve / API |
|-----------|-------------|
| Enter / appear (~70% of moves) | `easeOutCubic` (`"outCubic"`, default), `easeOutUi`, `easeOutExpo` for punch |
| Exit / disappear | `easeInCubic` (`"inCubic"`) — **never `easeOut*` an exit** (`EASE_OUT_ON_EXIT`) |
| Reposition / morph while visible | `easeInOutCubic`, `easeInOutUi`, `easeDrawer`, `easeMaterial` |
| Custom curve | `cubicBezier(x1, y1, x2, y2)` |
| Apple duration + bounce spring | `easing: { duration: 0.55, bounce: 0.2 }` or `spring.at(sec, { duration, bounce })` |
| Continuous loops, rotation, marquees | `linear` (only here) |
| Playful entrance pop | `d.enter("pop", { origin })` or `"playful"` spring — entrances only, bounce ≤ 0.3 |

**Origin, scale & polish rules:**
- Never animate from `scale: 0` (`SCALE_FROM_ZERO`) — start at `scale: 0.9`–`0.95` with `fromOpacity: 0`.
- Set `origin` on `Frame`, `Stack`, or `MotionOpts` so popovers/cards scale from their trigger (modals stay centered).
- Keep `blur` ≤ `20px` (`BLUR_OVER_BUDGET`) on `d.enter("materialize")` and `transitions.blurCrossfade`.
- Always pair `numberTicker()` with `Text({ tabularNums: true })` (`JITTERY_TICKER`).
- Compose entrance + ambient motion (`float()`, `pulse()`, `orbit()`, `shimmer()`) or expressive physics (`anticipation()`, `squashStretch()`, `arc()`, `shake()`) via `composeMotion()`.
- Multi-scene transitions from `@foxworth/superimg/compose`: `transitions.blurCrossfade`, `transitions.wipe`, `transitions.directional`, `transitions.materialize`.

## Stagger Rules

```ts
import { stagger } from "@foxworth/superimg/stdlib";

// Wave stagger: non-uniform delays + automatic cascade cap (preferred)
const wave = stagger.wave(items, d.in("enter"), {
  windowSeconds: 1.2,
  eachMs: 50,
  capMs: 400,
  from: "start",
  maxStaggered: 6,
});

// Millisecond gaps with delay easing + 500ms cascade cap
const rows = stagger.ms(items, d.in("enter"), {
  windowSeconds: 1.2,
  eachMs: 50,
  capMs: 500,
  from: "start",
  delayEase: "easeOutCubic",
});
```

- **30–80ms between siblings**; ~100ms between distinct groups.
- **Cap total stagger ≤ 500ms** regardless of item count (`UNIFORM_STAGGER` flags metronomic equal gaps).
- Each item's own animation must be **longer than the stagger gap** (e.g., `400ms` move with `50ms` gaps) so entrances overlap smoothly.

## Safe-Area & Framing Rules

- **Safe areas:** Keep all action inside the central 90% and all text inside the central 80% (`Safe({ preset: "broadcast" })` or `getSafeBox(ctx.width, ctx.height, "broadcast")`).
- **9:16 vertical social (`1080x1920`, `tiktok`):** Avoid the top ~12% (username UI), bottom ~18% (captions), and right ~14% (engagement buttons). Use `Safe({ preset: "social-vertical" })` or `getSafeBox(ctx.width, ctx.height, "social-vertical")`.
- **Text readability floor:** Hold text **fully settled** for at least `max(0.8s, wordCount / 3)` seconds (excluding entrance/exit). Keep beats ≤ 10 words; split longer copy across beats.
- **Frame-rendering physics (zero motion blur):**
  - Keep element velocity under ~⅓ frame-width per frame at 30fps (`STROBE_VELOCITY`).
  - Avoid ~1px/frame slow crawls that cause sub-pixel shimmer.
  - Always pass explicit centers to SVG rotations (`rotate(angle, cx, cy)`).
  - Expand SVG filter regions (`x="-20%" y="-20%" width="140%" height="140%"`) so blurs and displacements never clip.

## Zero-FFmpeg Visual Review & Critique Loop

Never shell out to `ffmpeg` or `magick montage` to extract frames or build contact sheets. SuperImg's CLI generates deterministic contact sheets and frame PNGs directly:

1. **Structural & craft check at target size:**
   ```bash
   superimg check foo.media.ts --for 1080x1920 --craft
   ```
   Resolve layout/contrast/SVG issues (`ZERO_BOX`, `EMPTY_CONTAINER`, `TEXT_OUTSIDE_PARENT`, `FLOW_TEXT_LINE_OVERLAP`, `UNPAINTED_STAGE`, `LOW_CONTRAST_TEXT`, `SPARSE_FOCAL`, `MISSING_EDITION`) and motion craft issues (`SCALE_FROM_ZERO`, `EASE_IN_ON_ENTER`, `EASE_OUT_ON_EXIT`, `UNIFORM_STAGGER`, `DOUBLE_ENTRANCE`, `BLUR_OVER_BUDGET`, `JITTERY_TICKER`, `NO_MOTION_HIERARCHY`, `STROBE_VELOCITY`, `MISSING_REDUCED_MOTION`).
2. **Pre-encode visual review (`contact-sheet.png` + frame PNGs):**
   ```bash
   superimg inspect report foo.media.ts --for 1080x1920 --at 0.8s,1.9s,6.2s --review
   ```
   If `--at` is omitted, `--review` automatically samples every director act/phase hold (`superimg inspect report foo.media.ts --for 1080x1920 --review`). Inspect the generated `contact-sheet.png` and individual frame PNGs in `.superimg/reviews/...`.
3. **Direct file export + post-encode movie review:**
   ```bash
   superimg export foo.media.ts --for 1080x1920 --review -o foo-9x16.mp4
   ```
   Writes `foo-9x16.mp4` directly and decodes the actual MP4 bytes to produce a post-encode `contact-sheet.png` and frame PNGs.

### Findings Table Format

When reporting code or motion-craft findings, use a crisp markdown table:

| Before | After | Why |
| --- | --- | --- |
| `d.motion({ scale: 0 })` | `d.enter("pop", { scale: 0.92, origin: "bottom left" })` | Avoids popping from zero; anchors scale to trigger (`SCALE_FROM_ZERO`) |
| `stagger(cards, p, { each: 0.1 })` | `stagger.wave(cards, p, { windowSeconds: 1.0, eachMs: 50, capMs: 360 })` | Replaces uniform metronome delays with a capped wave (`UNIFORM_STAGGER`) |
| `Text(Math.round(val))` | `Text({ tabularNums: true }, Math.round(val))` | Locks numeral width during ticker updates (`JITTERY_TICKER`) |

### Final Critique Checklist

- [ ] Cast assigned: one `Lead` per beat, quieter `Support`, fade-only `Decoration`, `Static` containers (`NO_MOTION_HIERARCHY`)
- [ ] One entrance per container — never animate a container and stagger its children (`DOUBLE_ENTRANCE`)
- [ ] Entrances ease out (`easeOutUi` / `easeOutCubic` / spring); exits ease in (`easeInCubic`) and run ~25% faster (`EASE_IN_ON_ENTER`, `EASE_OUT_ON_EXIT`)
- [ ] Zero `scale: 0` entrances (`SCALE_FROM_ZERO`); origin-aware triggers set `origin`
- [ ] Group entrances use `stagger.wave` or `delayEase`, total ≤ `500ms` (`UNIFORM_STAGGER`)
- [ ] Counters use `Text({ tabularNums: true })` + `numberTicker()` (`JITTERY_TICKER`)
- [ ] Blur stays ≤ `20px` (`BLUR_OVER_BUDGET`); fast moves stay below strobing velocity (`STROBE_VELOCITY`)
- [ ] Interactive/driven scenes stay < `300ms` for functional moves and honor `ctx.reducedMotion` (`MISSING_REDUCED_MOTION`)
- [ ] Settled holds exist (`≥ 1s` of stillness after key compositions settle); text settles ≥ `max(0.8s, words / 3)` seconds inside target safe area
- [ ] `contact-sheet.png` from `--review` inspected at target resolution before calling work done
