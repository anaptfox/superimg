# Synchronous previews and optional helpers

Use `@foxworth/superimg/runtime/html` for a realized media definition in React
SSR, a Worker, or a browser gallery. A preview needs no Chromium process, network
access, or player initialization. The host owns asset URLs and font loading.

## Author a drawing

Existing templates can keep using `ctx.std.svg.rough`. Declare dependencies that
source scanning can miss, including destructured aliases and imported helpers.

```ts
import { video, Text } from "@foxworth/superimg";

const media = video({
  duration: "2s",
  fps: 24,
  poster: "1s",
  requires: { stdlib: ["rough"] },
  render({ std: s }) {
    const { rough: pen } = s.svg;
    const markup = pen.path("M0 0 L100 0 L100 50 Z", { seed: 7 });
    return Text({}, `Drawing contains ${markup.length} characters`);
  },
});
```

To use a helper outside a render context, import it directly. This also works
inside a render callback. Direct calls need no context pack or declaration.

```ts
import { rough } from "@foxworth/superimg/stdlib/rough";

const ink = rough.path("M0 0 L100 0 L100 50 Z", { seed: 7 });
```

The result is SVG path markup. Use it in a trusted SVG document or embed.
For portable native drawings use typed Vector primitives. A CLI still containing
an HTML embed requires an HTML-capable rasterizer such as `--rasterizer blitz`.

## Configure the host once

Previously, the host rendered a bare frame, separately resolved the edition
dimensions and passed them to the responsive wrapper.

```ts
import { renderToHtml, renderMediaFrameHtml } from "@foxworth/superimg/runtime/html";

const html = renderToHtml({ media, seconds: 1, snapToFrame: false, stdlib });
const responsive = renderMediaFrameHtml({ html, width, height });
```

The renderer uses the dimensions from the actual render. Its prepared stdlib
is local to that renderer. Different requests can share it.

```ts
import { createRenderer } from "@foxworth/superimg/runtime/html";
import { rough } from "@foxworth/superimg/stdlib/rough";

const renderer = createRenderer({
  packs: [rough],
  assetResolver: filename => "/static/" + filename,
  reducedMotion: true,
});

const status = renderer.check(media);
const description = renderer.describe(media, { probePhases: true });
const responsive = renderer.frame(media, {
  at: { seconds: 1 },
  sampling: "exact",
  responsive: true,
  label: "Drawing preview",
});
const poster = renderer.poster(media);
const { html, canvas, fonts, fontCss, stylesheets, inlineCss } = renderer.render(media);
```

- `html()` returns a string. `render()` also reports canvas and style inputs.
  Use `fontStylesheetLinks` from `@foxworth/superimg/inspection` with the returned
  font specs when the host allows Google Fonts.
- `poster()` defaults to responsive framing and uses an explicit request time,
  the authored poster, then frame zero. `frame()` defaults to a plain frame.
- Use one of `at: { frame: 24 }`, `at: { seconds: 1 }`, or `at: { progress: 0.5 }`.
  Encoded sampling uses the existing discrete frame clock. Exact sampling
  preserves timestamps, including near loop boundaries. Legacy top-level
  selectors and `snapToFrame` remain available on `renderToHtml`.
- Supply `assets` for metadata, `assetResolver` for URLs and `reducedMotion` for
  the host preference. These can be overridden per render.
- `check()` reports known stdlib requirements and missing names. Read
  `complete` alongside `ok`. A source scan cannot prove that all dependencies
  were found. Interactive children are never instantiated by this check.
- `describe()` runs no render unless probing is requested. For ordinary animated
  media inspect `phaseProbe.status` alongside `phases`. A throw before director
  capture is unavailable, a throw after capture yields partial evidence.
- A missing helper throws an error with `code: "SUPERIMG_STDLIB_MISSING"`,
  `capability` and `remediation`. The legacy adapter accepts
  `stdlib: prepareEdgeStdlib({ packs: [rough] })`. Array-based narrowing remains
  supported. `describeEdgeStdlib(stdlib)` lists installed capabilities including
  foundational timing helpers.

## Optional imports

Append the subpath to `@foxworth/superimg/stdlib/`. Import the named pack
to supply a context, or import individual functions for direct use.

| Subpath | Pack | Use |
| --- | --- | --- |
| rough | rough | Seeded SVG paths and shapes |
| date | date | Date formatting and explicit reference instants |
| code | code | Tokenization and highlighting |
| viz | viz | Charts, scales and geometry |
| katex | katex | Equation markup and CSS |
| mermaid | mermaidPack | Wrap previously rendered diagram SVG |
| lottie | lottiePack | Emit player markup and inspect animation metadata |

Lottie playback needs the host's player. Mermaid layout must happen before
render. Existing Three compatibility programs still use the async runtime.

## Reproducible data

Replace ambient `random()`, `randomInt()`, `shuffle()` and shared `setNoiseSeed()`
with isolated streams. Create a fresh stream for each evaluation with the same
inputs. Advancing a module-global stream would make seeking order-dependent.

```ts
import { createRandom, createRandomInt, createShuffle, createNoise } from "@foxworth/superimg/stdlib";
import { relativeTimeAt } from "@foxworth/superimg/stdlib/date";
import { verify } from "@foxworth/superimg/runtime";

const x = createRandom(7)(0, 100);
const index = createRandomInt(7)(0, 3);
const order = createShuffle(7)(["a", "b", "c"]);
const height = createNoise(7).noise2D(2, 5);
const age = relativeTimeAt("2026-01-01T12:00:00Z", "2026-01-01T13:00:00Z");
const report = verify(media, { determinism: true });
```

With `determinism: true`, verification compares rendered HTML at sampled times
in forward and reverse order. Inspect `report.determinism` for mismatches.
Matching samples leave unsampled frames, decoded pixels and audio unverified.
