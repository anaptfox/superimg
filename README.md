# SuperImg

**The deterministic media kernel & verification runtime.**

Author media once as a pure function of time, canvas, and data—then compile it across **Web, Edge, MP4/PNG/SVG, iOS (Metal), and Android (Skia)**, verify layout/motion/audio causally before encoding, embed it live or interactively in apps, or build genre-native **Media Libs** (`defineMediaLib()`) on top.

<p align="center">
  <a href="docs/assets/launch-film.mp4">
    <img src="docs/assets/hero.gif" alt="SuperImg launch film: Peg performs a trick on a pencil-test sheet, then the same scene becomes a poster, a website, and a multi-format campaign kit." width="880" />
  </a>
  <br />
  <sub>
    Made with SuperImg · <a href="docs/assets/launch-film.mp4">Watch full 1080p MP4 (0:35)</a> · <a href="examples/marketing/superimg-launch/superimg-launch.media.ts">Read the source</a>
  </sub>
</p>

SuperImg isn't on npm yet. [Build it from source](#build-from-source).

---

[Upgrade to 0.4](docs/sdk-04.md) · [Review one edit across four covers](examples/sdk-review/README.md) · [Export and play a campaign](examples/sdk-delivery/README.md)

## Why Baked Pixels Trap Your Work

Generating one-off HTML or raw pixels is cheap now. **Making media deterministic, verifiable, cross-platform, and editable by teams is not.** When you need a vertical reel, a square card, localized campaign kits, a live native/web preview, and causal visual CI—opaque `.mp4`/`.png` files force you to rebuild and re-check everything by hand.

SuperImg separates **authored representation**, **causal verification**, and **delivery**:

```text
scene(time, size, data) ──▶ typed tree (Frame / Stack / Text / Vector + entity/origin)
                                ├── DisplayList v1          (Web, Edge, iOS Metal, Android Skia)
                                ├── verify() / diff         (causal trajectories, audio, overlap, clips)
                                ├── Player / recordPath()   (live interactive ↔ deterministic video)
                                ├── sequence() / collection (reusable Programs & batch kits)
                                └── defineMediaLib()        (plug-in genre compilers & Sigil packs)
```

Just as LLVM separates front-end languages from target backends, SuperImg gives both humans and agents one deterministic media IR, a structural/temporal/audio verifier, and a multi-substrate runtime—**before a single frame is encoded.**

---

## 30 Seconds of Real Code

First, author one reusable scene module (`announce.media.ts`). Notice what is *absent*: no codec settings, no output paths, and no platform IDs—only content, timing, and responsive layout:

```ts
import { video, Frame, Stack, Text } from "@foxworth/superimg";

export default video({
  size: { width: 1920, height: 1080 },
  duration: "6s",
  sample: { title: "Launch day", eyebrow: "v1.0" },
  editions: {
    square: { size: { width: 1080, height: 1080 } },
  },
  render(ctx) {
    const t = ctx.director({ enter: "20%", hold: "65%", exit: "15%" });
    const compact = ctx.width <= ctx.height;

    return Frame(
      { width: "fill", height: "fill", fill: "#0b1020" },
      Stack(
        { width: "fill", height: "fill", align: "center", justify: "center", gap: 18 },
        Text({ variant: "eyebrow", color: "#93c5fd" }, ctx.data.eyebrow),
        Text(
          {
            variant: "display",
            color: "#ffffff",
            size: compact ? 64 : 84,
            maxWidth: ctx.width * (compact ? 0.78 : 0.85),
            align: "center",
            motion: t.motion({ y: 24, exit: true }),
          },
          ctx.data.title,
        ),
      ),
    );
  },
});
```

Now give that **exact same module** three different lives without copying it:

**1. Import it into a larger film (`launch.media.ts`):**

```ts
import { sequence, time } from "@foxworth/superimg/compose";
import opener from "./opener.media";
import announce from "./announce.media";

const launch = sequence([
  { id: "opener", content: opener, hold: "1.5s" },
  { id: "announce", content: announce },
]);

export default time(launch, { size: { width: 1920, height: 1080 }, fps: 30 });
```

**2. Play it live inside your React or browser app:**

```tsx
import { Player } from "@foxworth/superimg/react";
import announce from "./announce.media";

export function LaunchBanner() {
  return <Player media={announce} data={{ title: "Media as code" }} controls />;
}
```

**3. Check it, inspect a frame, and export for every destination:**

```bash
npx superimg check announce.media.ts
npx superimg inspect still announce.media.ts --at 1.5s
npx superimg export announce.media.ts --for youtube --for 1080x1920.mp4 --for instagram-square
```

Need programmatic export or single-frame rendering from Node without shelling out to the CLI? Pass the exact same value to `@foxworth/superimg/runtime`:

```ts
import announce from "./announce.media";
import { init, check, render, exportMedia } from "@foxworth/superimg/runtime";

const runtime = await init();
try {
  await check(announce, { runtime });
  const frame = await render(announce, { runtime, as: "html", at: "1.5s" });
  const bundle = await exportMedia(announce, { runtime, for: ["youtube", "instagram-square"] });
  try {
    for (const artifact of bundle.artifacts) {
      await artifact.bytes(); // portable stream/bytes; host owns publication
    }
  } finally {
    await bundle.dispose();
  }
} finally {
  await runtime.dispose();
}
```

---

## Why One Idea Unlocks Four Things

Every concept in SuperImg earns its name only when a concrete problem demands it.

### 1. One scene, many lives (`size` + `editions` + `--for`)

`render(ctx)` receives content coordinates (`ctx.width`, `ctx.height`, `ctx.data`, `ctx.timeline`) and **never** receives destination IDs, codecs, or output paths. Your root render reflows across aspect ratios; add an explicit **`editions`** entry only when an exact aspect ratio deserves different art direction.

Before reading the table below, pause and predict: **what happens if you run `superimg export hero.media.ts --for instagram-square` on a 16:9 video that has *no* `editions.square`?**

```text
authored scene          requested target        result

1920×1080 + square ed.  instagram-square        renders square edition (1080×1080)
1920×1080 (no edition)  instagram-square        MISSING_EDITION (refused before encode)
1920×1080               1080x1920.mp4           reflows root render to 1080×1920
```

SuperImg refuses to silently letterbox landscape artwork into a square frame. Choose an explicit helper (`video()`, `image()`, `svg()`, `ogImage()`, or `define()`) so each medium keeps honest defaults without pretending one unchanged layout fits everywhere.

### 2. Catch broken frames before encoding (`check` + typed tree)

Because `render(ctx)` returns a typed tree (`Frame`, `Stack`, `Text`, `Vector`, `vector.*`) rather than an opaque video stream or raw HTML string, `superimg check` inspects layout geometry, contrast, and temporal continuity *before* launching an encoder:

```text
defect in source                      caught by `check`
────────────────────────────────────  ──────────────────────────
Text placed on an unpainted stage     UNPAINTED_STAGE
Dark text on a dark fill              LOW_CONTRAST_TEXT
Collapsed box or empty container      ZERO_BOX / EMPTY_CONTAINER
Tiny artwork lost on a square stage   SPARSE_FOCAL
Unstable node identity across frames  IDENTITY_FLICKER
```

> **Be clear about what `check` proves:** Structural checks catch missing backgrounds, broken contrast, collapsed geometry, and missing editions before rendering. They cannot judge whether a composition *looks* great—or measure text contrast over opaque `Image()` / `Html()` escape-hatch artwork. Capture a frame with `inspect still <file> --at 1.5s`. Use `inspect report <file> --review` to capture a labeled sheet for visual review.

### 3. Compose scenes & campaign kits (`Program` + `collection`)

Two higher-level structures fall straight out of pure media definitions:

- **Reusable compositions (`sequence`, `together`, `choose` → `time`):** Combine stills, videos, and nested programs under stable path IDs (`opener`, `chapter/demo`) with local asset scoping and timed audio, then project the same `Program` into a timed video or a host-driven manual presentation (`@foxworth/superimg/compose`).
- **Batch collections (`collection`):** Materialize one media program against a static array or a server-only provider. Before browser bundling, the compiler splits server data from media code so secrets, Node imports, and raw datasets never leak into browser bundles or IR artifacts:

```text
catalog.media.ts
  ├── entries: loadProducts()  ──▶ server snapshot (frozen once, never bundled to browser)
  └── media: image<Product>()  ──▶ browser-safe MediaDefinition × N entries × destinations
```

### 4. Drive it live, make it interactive, or tell whole stories

Because the browser `Player` evaluates the exact same deterministic render function as the exporter, your media doesn't retire after export:

- **Passive & driven playback (`@foxworth/superimg/player`, `/react`):** Play scenes inline, render zero-JS `<MediaFrame>` stills, or attach `drive="scroll"` (page story) or `drive="pointer"` (scrub/follow) without rewriting animation logic.
- **Singular interactive scenes (`@foxworth/superimg/interactive` + `/react`):** Author live host-controlled widgets with named semantic actions and step guides—kept in a dedicated import so ordinary playback carries zero interactive weight, and never wrapped in `collection()`.
- **Review & portable takes (`@foxworth/superimg/review`):** Review plans plus portable take recording, diffing, and restoration. Multi-shot films and the `*.script.md` format live in Fireside's `@fireside/story`, built on SuperImg's public API.
- **Host & agent automation (`@foxworth/superimg/inspection/boundary`, `@foxworth/superimg-interactions`):** Mount Boundary-native Preview, Media, Edit, and Render Programs with scoped footprints, static multi-step workflow `Plan`s (`createMediaCheckPlan`, `createMediaPublishPlan`, `analyzeMediaPlan`), and atomic hot-reload `BindingSlot`s (`createPreviewInteractionSlot`, `createMediaInteractionSlot`).

---

## The Whole Model in One Picture

```text
*.media.ts  ──▶  MediaDefinition / Program (pure function of time, size, data)
                        │
                ┌───────┼───────────────┬────────────────────┐
                ▼       ▼               ▼                    ▼
             `check`  Player       collection()        `export --for`
         (structural  (live app /   (N entries ×      (canvas + encoder →
          preflight)   scroll /      frozen snapshot)  atomic bundle)
                       interactive)
```

**When to use SuperImg:** Use it when media needs to live in your repo, react to data, stay consistent across formats, or run inside your software. For a one-off hand-edited video cut with bespoke timeline tweaks, a traditional NLE is the right tool.

---

## Build With Your Coding Agent & Run Locally

SuperImg ships authoring skills covering brief, visual design, motion craft, review, variants, and export:

| Agent | Install |
| --- | --- |
| Claude Code | `claude plugin marketplace add anaptfox/superimg && claude plugin install superimg@superimg` |
| Grok CLI | `grok plugin install superimg --trust` |
| Codex, Cursor, Windsurf, Cline, and others | `npx skills add anaptfox/superimg -a <agent>` |

Give your coding agent a concrete first project and a second use:

> Add SuperImg to this project. Create a short launch scene in its own `*.media.ts` module with explicit sample data. Import that scene into a second composition instead of copying it. Check the media, inspect the rendered frames, and export a video and a poster. Keep reusable source in the repo.

### Verify your environment & run the README example

```bash
# Check native rendering and encoder availability
npx superimg doctor --json

# From this repository checkout, run the verified README example test:
pnpm --filter @foxworth/superimg exec vitest run src/__tests__/readme-example.test.ts
```

**Trust boundary:** The CLI (`@foxworth/superimg-cli`) compiles first-party `*.media.ts` files in-process; downstream hosts compile them with their own Rolldown/OXC and pass realized values into runtime and player. SuperImg does not publish a general compiler library, and untrusted user-submitted templates are out of scope. See [SECURITY.md](SECURITY.md).

---

### Build from source

SuperImg builds two dependencies from GitHub: [`anaptfox/boundary`](https://github.com/anaptfox/boundary) and [`anaptfox/sigil`](https://github.com/anaptfox/sigil). Sigil is private, so your GitHub account needs read access to it. You also need Node, pnpm, [`just`](https://github.com/casey/just) and the [GitHub CLI](https://cli.github.com).

```bash
gh auth login        # with an account that can read both repos
git clone https://github.com/anaptfox/superimg.git
cd superimg
just vendor          # builds the pinned Boundary and Sigil commits, then installs
just build
```

## Where to Go Next

| Goal | Start here |
| --- | --- |
| Learn the core model & write your first scene | [Getting started](https://taronfoxworth.com/superimg/docs/getting-started) · [Concepts](https://taronfoxworth.com/superimg/docs/concepts) |
| Author scenes, layouts, vectors, audio, and charts | [API reference](docs/api.md) · [Typed charts](docs/charts.md) · [Audio](docs/audio.md) |
| Embed passive, scroll-driven, or interactive media | [Player guide](docs/player-guide.md) · [Semantic scenes](docs/semantic-scenes.md) |
| Record and diff export takes | [Takes](docs/takes.md) |
| Inspect live previews & automate edits/exports with Boundary | [Browser inspection](docs/inspection.md) · [Exact source edits](docs/exact-source-edits.md) · [Native media interactions](docs/interactions.md) |
| Browse examples & contributor gates | [Example index](examples/README.md) · [Testing guide](docs/testing.md) · [Docs index](docs/README.md) |

### Packages & Subpaths

| Import | Role |
| --- | --- |
| `@foxworth/superimg` | Authoring helpers (`video`, `image`, `svg`, `ogImage`, `define`, `collection`), layout & vector tree (`Frame`, `Stack`, `Text`, `Vector`, `vector`, `svgFragment`, `Fill`, `Image`, `Video`, `Html`) |
| `@foxworth/superimg/stdlib` | Unified tree-shakeable pure helpers (`clamp`, `lerp`, `span`, `env`, `seededRandom`, easings, `mix`, `alpha`, `onN`, `exposure`, `noise`, `boil`, `getSafeBox`, `stagger`, `spring`) |
| `@foxworth/superimg/compose` · `/scene` | Retained composition (`sequence`, `together`, `choose`, `time`, `present`, `prepareProgram`) and spatial scenes (`visual`, `Instance`, `Scene`) |
| `@foxworth/superimg/runtime` | Value-first `init`, `check`, `inspect`, `render`, `renderResponse`, `exportMedia`, `shutdown` |
| `@foxworth/superimg/runtime/html` | Pure synchronous request-time HTML projection (`renderToHtml`, `describeMedia`, `renderMediaFrameHtml`) |
| `@foxworth/superimg/player` | Framework-neutral passive (`createDomPlayer`), driven (`Player`), scrubber, and `MediaSession` |
| `@foxworth/superimg/react` | Passive React `<Player>`, `<MediaFrame>`, `<InteractivePlayer>`, and hooks (opt-in browser compiler: `/react/compile`) |
| `@foxworth/superimg/interactive` | Singular host-driven interactive definitions (`defineInteractive`) and framework-neutral controllers (`createInteractivePlayer`) |
| `@foxworth/superimg/next` · `/astro` · `/react-router` · `/tanstack-start` · `/docusaurus` · `/vite` | First-party framework & bundler integrations (optional peer deps) |
| `@foxworth/superimg/review` · `/charts` · `/arrange` · `/code` · `/destinations` | Review + takes, typed charts, arrangements, code studio, and schema-0 destinations |
| `@foxworth/superimg/inspection` · `/inspection/boundary` | Live preview snapshots, semantic bounds, Boundary preview mount & atomic hot-reload slots |
| `@foxworth/superimg/browser-export` | Browser DOM/SVG/PDF capture |
| `@foxworth/superimg-cli` | CLI binary (`superimg`: `dev`, `check`, `inspect`, `export`, `edit`, `doctor`, `setup`) |
| `@foxworth/superimg-interactions` | Node-only Boundary Media, Edit, and Render Programs, static workflow `Plan`s, and hot-reload `BindingSlot`s |

## License

Open source under the MIT License. See [LICENSE](LICENSE).
