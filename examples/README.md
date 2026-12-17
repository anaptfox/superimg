# SuperImg Examples

Write a media program once — play it live, export it anywhere.

The public catalog is indexed in `_templates.json`. For this checkout, install
the workspace dependencies from the repository root using the pinned Node.js
and pnpm versions. See [repository setup](../docs/testing.md).

## Author (CLI)

Use with `superimg check`, `superimg export --for …`, and `superimg dev`.

- **hello-world** — First program
- **og-card** / **url** — Stills and link cards
- **responsive-demo** / **shorts** — Editions and a reel canvas
- **lockup-tour** — One lockup, many materials
- **[superimg-launch](marketing/superimg-launch/README.md)** — The 35-second SuperImg launch film: one shared Peg visual reused across pencil test, poster, website, and multi-format campaign kits
- **feature-launch** / **countdown** / **lower-thirds** — Marketing films
- **karaoke** / **terminal** / **code-reveal** / **code-focus** — Devrel and typed code highlighting
- **stats-card** / **changelog** / **bar-race** — Data that means something
- **chatgpt** / **tweet** / **meetup-announcement** — Interfaces, social, events
- **svg-draw** / **pelican-bicycle** / **wow-demo** — Vector films, not a primitive zoo
- **status-badge** — Static SVG with data variants
- **[code-galaxy](marketing/code-galaxy/code-galaxy.media.ts)** — Project 14,000 stars into twelve vector paths as the camera orbits
- **[before-after-ui](marketing/before-after-ui/before-after-ui.media.ts)** — Compare sign-up forms with a wipe or split view
- **[markdown](developer/markdown/markdown.media.ts)** — Reveal prose line by line with styled text runs

### Migrating data for native examples

For **before-after-ui**, replace each `before` and `after` HTML/CSS pair with a
form record. Choose `design: "legacy"` or `design: "modern"`, then supply
`label`, `email`, `plan`, `action`, `hint` and an optional modern `heading`.
The form controls are drawings. For screenshots, use **before-after-image**.

For **markdown**, provide Markdown in `raw` and the displayed count in
`wordCount`. The example supports three heading levels, lists, block quotes,
fenced code, bold, italics, inline code and link labels. It displays other
syntax as text and no longer consumes an `html` field.

**Code Galaxy** uses deterministic perspective projection without a WebGL
context. Check native support from the repository root with

```bash
just cli check examples/marketing/code-galaxy/code-galaxy.media.ts --target native
```

Standalone projects outside that passive-player catalog include
[request-journey](basics/request-journey/README.md), an interactive lesson with a
browser host; [Bounce study](basics/bounce-study/README.md), a blind playback and
response-export example; [Braess's paradox](science/braess-paradox/README.md), a traffic
simulation; and [Works](showcase/works/README.md), a composed showcase.

## Embed (apps)

- **lockup-scroll** / **lockup-pointer** — Same tour, `drive="scroll"` vs `drive="pointer"`
- **react-player** — React `Player` host
- **hover-preview** — Hover-to-play
- **podcast-splash** — `collection()` batch
- **agent-investigation** — Explore an authored explanation with application controls

- **[queue-explainer](apps/queue-explainer/README.md)** — Interrupt a live explanation with controls or optional AI direction
- **[revision-review](apps/revision-review/README.md)** — Exact source edits, frozen before/after captures, prepared batch rehearsal and export
- **[interactive-showcase](apps/interactive-showcase/README.md)** — Live `createDomPlayer()` studio with auto-generated ViewModel inputs, entity hit-testing, and aspect-ratio switching across Lantern Fox, Packet Flow, and Field Note

## Flagship Showcases (v0.2 Capabilities)

- **[lantern-fox](showcase/lantern-fox/README.md)** — Interactive mascot & native widget (`defineInputs`, Apple-spring interruptible `defineStateMachine`, `morphPath`, `trim*`, `feather`, `measureVectorBounds` + `resolveSpatialLayout`, `recordPath`, `SIDL` v1 binary `DisplayList`)
- **[packet-flow](showcase/packet-flow/README.md)** — Interactive systems failover explainer & multi-aspect reel (`16:9` / `1:1` / `9:16` zero-overlap verification, `trimOffset` packet streams, `morphPath` reroute)
- **[field-note-studio](showcase/field-note-studio/README.md)** — Zero-coupling genre compiler (`defineMediaLib`, `superimg.config.ts`, Layer-1 Sigil data-only token packs, custom `CraftCritic`, `SpatialPin` → `diffTrajectories` causal isolation)

## Media libraries

[Campaign library](marketing/campaign-library/README.md) shares artwork between a still and a film, with explicit copy variants, square art direction and multiple delivery formats. For live applications, reuse the scroll/pointer and interactive hosts above; [Story Kit](composed/story-kit/README.md) retains a story for timed output and host-controlled presentation through `present()`.
