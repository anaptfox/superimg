---
name: animator
description: >
  Animation design craft for SuperImg video templates — timing, easing,
  staggering, choreography, scene framing, pacing, and SVG motion techniques. Use
  when designing or critiquing motion in *.media.ts templates, choosing durations
  or easing curves, choreographing scenes, or when an animation "feels off",
  stiff, robotic, or cluttered. Complements the superimg skill (API mechanics)
  with motion design judgment.
version: 0.4.0
---

# Animator Skill

How to make SuperImg animations feel intentional and alive. The `superimg` skill
teaches the tree and clock mechanics; this skill teaches choreography and motion
judgment. All rules cover deterministic `render(ctx)` frames rendered offline to
MP4/GIF as well as interactive and driven playback.

## Mental Model

**Motion is hierarchy.** Whatever moves commands the eye — a small moving
element beats a large static one.

- **One focal Lead per beat.** If two things demand attention at once, the
  scene fails. Cast every moving piece as `Lead`, `Support`, `Decoration`, or
  `Static`, and offset secondary motion by 50–150ms with smaller travel.
- **Every scene is establish → develop → resolve**, mapped directly onto
  `ctx.director({ enter, hold, exit }, { tone })`:
  - *Establish* (~15–25%): staged, choreographed entrances teach the layout.
  - *Develop* (~50–70%): held composition doing its job — text gets read,
    counters/charts land their point. Quiet ambient motion only.
  - *Resolve* (~15–20%): designed exits, ~25% faster than entrances (`exitPath`).
- **Stillness is a tool.** If everything moves always, nothing feels fast.
  For text/card explainers, budget motion around ⅓ of the scene and hold the
  rest for reading. Camera travel, process demonstrations, and material
  transformations may occupy a whole beat when continuous motion is the subject.

## Choreography: Cast & Relate

Good choreography cuts moving parts and runs related parts in parallel. Sequence
only when order carries meaning (reading order, cause → effect, or collision).

### Step 1 — Cast the elements (`d.cast`)

Assign a role to every element before picking timings:

| Role | What it is | Treatment | SuperImg API |
| --- | --- | --- | --- |
| **Lead** | The one focal element (headline, hero card, primary visual) | Moves first, travels the most, stays longest | `d.cast("lead", { id: "hero", y: 28 })` |
| **Support** | Secondary content following the lead (subhead, CTA, metric cards) | Follows with shorter, smaller travel | `d.cast("support", { id: "sub", y: 14 })` |
| **Decoration** | Pills, badges, hairline dividers, ambient accents | Opacity fade only (no travel) or static | `d.cast("decoration", { id: "pill" })` |
| **Static** | Stage floor, containers whose children animate | Does not animate | `d.cast("static")` or omit `motion` |

**Hard rules:**
- **One entrance per container.** Never animate a parent container's entrance
  *and* stagger its children (`DOUBLE_ENTRANCE`). Either carry children with
  the parent, or keep the container static and stagger its children.
- **No uniform stagger.** Never give siblings identical delay, distance, and
  easing (`UNIFORM_STAGGER`) — vary by role or use `stagger.wave()`.

### Step 2 — Relate each pair (`with` / `after` / `landWith` / Carry)

```ts
const d = ctx.director({ enter: "1.1s", hold: "2.2s", exit: "0.7s" }, { tone: "editorial" });

const title = d.cast("lead", { id: "title", y: 28 });
const badge = d.with(title, { id: "badge" });                   // Together: same beat
const sub = d.after(title, { overlap: "0.25s", y: 16 });        // Overlap: starts before lead finishes
const cta = d.landWith(title, { id: "cta", scale: 0.94 });      // Land with: settles as lead arrives
```

- **Together (`d.with`):** Elements belong to the same visual object or moment.
- **Overlap (`d.after(handle, { overlap })`):** Order carries meaning and elements
  can share the stage; slight overlap turns a queue into one gesture.
- **Sequence (`d.after(handle)`):** Only when overlap would collide or obscure.
- **Land with (`d.landWith`):** Accents, badges, or callouts that finish right as
  the Lead settles.
- **Carry:** Animate a parent `Frame` or `Stack` so children move as one unit.
- **Semantic camera & articulated rigs (`@foxworth/superimg/stdlib`):** For continuous camera travel, push-ins, and pull-backs, use `createCamera(viewport).track(...)` (logarithmic zoom interpolation) instead of manual matrix math. For characters or articulated machinery, use `figure()` / `joint()` so child limbs inherit parent transforms cleanly.

## Passive Video vs. Interactive & Driven UI

| Context | Duration & Stagger | Interactivity & Reduced Motion |
| --- | --- | --- |
| **Passive video (`video()`)** | Expressive emphasis allowed (500–1000ms hero settles, 100–150ms wave gaps, theatrical `arc()` / `squashStretch()`) | Viewer watches once; choreography can carry the narrative |
| **Interactive & driven UI (`defineInteractive`, `InteractivePlayer`, `drive="pointer"` / `"scroll"`)** | **Frequency gate:** never animate keyboard/100+×-daily actions; keep functional UI moves **< 300ms** (modals/drawers up to 400–500ms); **never stagger** high-frequency menus/lists | Must stay interruptible (springs / monotonic progress) and honor `ctx.reducedMotion` (`MISSING_REDUCED_MOTION`) |

`ctx.reducedMotion` automatically collapses `ctx.director()` motion to
opacity-only fades; check `ctx.reducedMotion` directly when driving custom
transforms (`arc()`, `shake()`, `orbit()`).

## Timing

| Motion | Duration |
| --- | --- |
| Micro feedback (opacity flick, small icon) | 100–200ms |
| Standard element enter (card, text block, shape) | 200–400ms |
| Element exit | **~25% shorter than its enter** |
| Large/full-frame move, hero reveal, scene transition | 400–700ms |
| Expressive emphasis (logo reveal, count-up, passive hero) | 500–1000ms |
| Camera travel / process / material transformation | Follows the demonstrated action; check readability |

- Duration is perceived **weight**: big/heavy elements move slower; small/light
  ones snap. Scale duration **sub-linearly** with distance (2× travel ≈ 1.3× time).
- Pacing: something visually meaningful should change every **3–5s**. Scenes
  run 3–8s (social beats 1.5–4s) and should **vary** — uniform pacing feels mechanical.

## Easing, Springs & Origin

| Situation | Curve / Spec |
| --- | --- |
| Enter / appear (~70% of moves) | `easeOutCubic` (default), `easeOutUi`, `easeOutExpo` for punch |
| Exit / disappear | `easeInCubic` (or `exitPath: "return" \| "continue" \| "fade"`) — **never `easeOut*` an exit** (`EASE_OUT_ON_EXIT`) |
| Reposition / morph while visible | `easeInOutCubic`, `easeInOutUi`, `easeDrawer`, `easeMaterial` |
| Continuous loops, rotation, progress fills | `linear` (only here) |
| Tactile spring (Apple duration + bounce) | `easing: { duration: 0.55, bounce: 0.2 }` or `spring.at(sec, { duration, bounce })` |
| Playful entrance pop | `d.enter("pop", ...)` or `"playful"` spring — entrances only, bounce ≤ 0.3 |

**Tones (`ctx.director(phases, { tone })`):** `"premium"` | `"playful"` |
`"broadcast"` | `"social"` | `"editorial"` | `"apple"`.

**Scale & Origin rules:**
- **Never animate from `scale: 0`** (`SCALE_FROM_ZERO`). Nothing in physics
  appears from zero size — start at `scale: 0.9`–`0.95` with `fromOpacity: 0`.
- **Origin-aware scaling:** Set `origin` on `Frame`, `Stack`, or `MotionOpts`
  (e.g., `origin: "bottom left"`) so cards, tooltips, and popovers grow from
  their trigger/anchor. Centered modals keep the default center origin.
- **Blur budget:** Use subtle blur (`2–12px`) to mask crossfades (`materialize`,
  `transitions.blurCrossfade`); keep `blur <= 20px` (`BLUR_OVER_BUDGET`).

## Stagger

```ts
import { stagger } from "@foxworth/superimg/stdlib";

// Wave stagger: non-uniform delays + automatic cascade cap (preferred)
const items = stagger.wave(cards, d.in("enter"), {
  windowSeconds: 1.1,
  eachMs: 55,
  capMs: 400,
  from: "start",
  maxStaggered: 6,
});

// Millisecond stagger with custom delay curve
const rows = stagger.ms(list, d.in("enter"), {
  windowSeconds: 1.0,
  eachMs: 45,
  capMs: 360,
  delayEase: "easeOutCubic",
});
```

- **30–80ms between siblings**; ~100ms between distinct groups.
- **Cap total stagger ≤ ~500ms** — use `stagger.wave` (`maxStaggered` lets late
  items arrive together so item 20 never waits 20×).
- Each item's own animation must be **longer than the stagger interval** so
  entrances overlap and flow as a wave.

## Animation Vocabulary Quick Reference

| Vocabulary Term | SuperImg API |
| --- | --- |
| Pop / Scale / Rise / Fade / Slide in | `d.enter("pop" \| "scale" \| "rise" \| "fade" \| "slide", opts)` |
| Materialize (opacity + scale + soft blur) | `d.enter("materialize", opts)` |
| Clip Reveal (directional inset wipe) | `d.enter("reveal", { clip: { from: "left" \| "right" \| "top" \| "bottom" } })` |
| Cast & Relate | `d.cast("lead" \| "support" \| "decoration" \| "static", opts)`, `d.with`, `d.after`, `d.landWith` |
| Stagger wave | `stagger.wave(items, progress, { windowSeconds, eachMs, capMs, maxStaggered })` |
| Blur crossfade / directional / wipe | `transitions.blurCrossfade`, `transitions.wipe`, `transitions.directional`, `transitions.materialize` |
| Origin-aware transform | `Frame({ origin: "bottom left", motion })` / `d.enter("pop", { origin: "top right" })` |
| Number ticker + tabular numerals | `numberTicker(from, to, p, opts)` + `Text({ tabularNums: true })` |
| Ambient float / pulse / orbit / shimmer | `float()`, `pulse()`, `orbit()`, `shimmer()` composed via `composeMotion()` |
| Expressive impact & path | `anticipation()`, `squashStretch()`, `arc()`, `shake()` |
| Apple spring & boundary physics | `{ duration, bounce }`, `spring.at()`, `rubberband()`, `projectMomentum()` |

See `docs/motion-vocabulary.md` for copy-ready snippets of every term.

## Framing & Offline Rendering Gotchas

- **Safe areas:** Wrap copy in `Safe({ preset: "broadcast" })` (or `"social-vertical"` for 9:16). Keep action inside 90%, text inside 80%.
- **Text readability floor:** `max(0.8s, wordCount ÷ 3 seconds)` fully *settled*
  on screen. Always set `tabularNums: true` on animated counters (`JITTERY_TICKER`).
- **Zero motion blur offline:** Keep element velocity under ~⅓ frame-width per
  frame at 30fps (`STROBE_VELOCITY`). Avoid ~1px/frame crawls (shimmer).
- **SVG centers & filter bounds:** Rotate/scale SVG around explicit centers;
  expand filter regions (`x="-20%" y="-20%" width="140%" height="140%"`).
- **Don't mix clocks in one property:** Compose entrance/exit (`director`) with
  ambient motion (`timeline.seconds`) cleanly via `composeMotion()`.

## Critique Checklist

Run before calling any animation done:

- [ ] Clear hierarchy: one `Lead`, quieter `Support`, fade-only `Decoration`, `Static` containers (`NO_MOTION_HIERARCHY`)
- [ ] One entrance per container — never animate a container AND stagger its children (`DOUBLE_ENTRANCE`)
- [ ] Entrances ease out (`easeOut*` / spring); exits ease in (`easeIn*`) and run ~25% faster (`EASE_IN_ON_ENTER`, `EASE_OUT_ON_EXIT`)
- [ ] Zero `scale: 0` entrances (`SCALE_FROM_ZERO`); origin-aware triggers set `origin`
- [ ] Non-uniform stagger via `stagger.wave` / `delayEase`, total ≤ 500ms (`UNIFORM_STAGGER`)
- [ ] Counters use `Text({ tabularNums: true })` + `numberTicker()` (`JITTERY_TICKER`)
- [ ] Blur stays ≤ 20px (`BLUR_OVER_BUDGET`); fast travel stays below strobing speed (`STROBE_VELOCITY`)
- [ ] Interactive/driven UI obeys < 300ms budget and honors `ctx.reducedMotion` (`MISSING_REDUCED_MOTION`)
- [ ] Holds ≥ 1s after key beats settle; text settled ≥ `max(0.8s, words ÷ 3)` inside title-safe

## Workflow

Iterate with SuperImg's built-in review loop — **never shell out to `ffmpeg` or `magick montage`**:

```bash
just cli check <name> --for 1080x1920 --craft                   # layout + all craft codes
just cli inspect report <name> --for 1080x1920 --review         # contact-sheet.png + frame PNGs
just cli inspect report <name> --diff 0.3,0.8 --json            # did the beat land?
just cli export <name> --for 1080x1920 --review -o out.mp4      # final delivery + post-encode contact sheet
```

## References

- **[references/motion-craft.md](references/motion-craft.md)** — Cast & Relate
  choreography, Disney principles, easing/spring/Apple physics guide, full
  vocabulary table and recipes
- **[references/scene-framing.md](references/scene-framing.md)** — composition,
  focal hierarchy, phase recipes, scene transitions and momentum
- **[references/svg-techniques.md](references/svg-techniques.md)** — draw-on,
  morphing, mask reveals, hand-drawn aesthetics, text animation patterns
- **`docs/motion-vocabulary.md`** — copy-ready
  API cheat sheet for every motion vocabulary term
- **`../superimg/SKILL.md`** — core tree, director, and CLI reference
