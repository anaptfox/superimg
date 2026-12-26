# SuperImg 0.4 migration guide

Start with [one headline across four covers](../examples/sdk-review/README.md). Select the overlap on Square / Night, follow the source reference and try the shorter headline. Both views seek to the same sample. The other three outputs stay visible during the correction.

## From one title to a reviewed still

The schema supplies defaults and types. Use `sample` for additional application data. Define a stable entity and give it a source reference your host understands.

```ts
import { defineInputs, Frame, input, Text, video, type DataOf } from "@foxworth/superimg";
import { diffTrajectories, planOutputs, verify } from "@foxworth/superimg/runtime";
import { renderToHtml } from "@foxworth/superimg/runtime/html";
import { expectMedia } from "@foxworth/superimg/testing";

const cover = video({
  duration: "2s", fps: 24, size: { width: 800, height: 450 },
  inputs: defineInputs({ title: input.string("Morning ferry") }),
  sample: { issue: 7 },
  editions: { square: { size: { width: 450, height: 450 } } },
  variants: { morning: {}, evening: { title: "Night crossing" } },
  render({ width, height, data }) {
    return Frame({ width, height },
      Text({ entity: "title", sourceRef: "cover.ts#title", size: 32 },
        data.issue + " / " + data.title));
  },
});

type CoverData = DataOf<typeof cover>;
const still = renderToHtml({ media: cover, seconds: 1 });
const edit: Partial<CoverData> = { title: "Night crossing" };
const diff = diffTrajectories(cover, cover, {
  times: [0, 1], after: { data: edit },
});
expectMedia(diff).toHaveNoNewClipping().toHaveNoNewOverlaps();

const plan = planOutputs(cover, {
  editions: ["root", "square"], variants: ["morning", "evening"],
  format: "png", at: "1s",
});
for (const target of plan) {
  console.log(target.editionId, target.variantId, renderToHtml({ target }).length);
}
const checks = verify(plan);
for (const { target, report } of checks.results) {
  if (!report.ok) console.warn(target.editionId, target.variantId, report.findings);
}
```

On a rendering host, use `const bundle = await exportMedia(plan)` from `/runtime`. Read `bundle.artifacts`, then call `await bundle.dispose()` in a finally block. Call `await shutdown()` when the host is finished. See the [delivery example](../examples/sdk-delivery/README.md) for a live embed, two movies, a poster, SVG artwork and an interaction replay.

- `planOutputs` accepts one deterministic definition. Use `for` for exact delivery targets or `editions` and `format` for authored canvases. The root edition has the coordinate `default`. Match targets by edition, variant and rendition IDs. The planner sorts variants.
- Select variants explicitly when several are declared. Without a selection the base content is used. Square export requires square artwork. Alternate dimensions preserve the clock. A shorter cut needs its own timing.
- Explicit edition IDs survive a size collision with the root. A size-only request keeps the default artwork on an exact root match. The plan snapshots sample, selected input and variant data. Keep render closures pure and referenced assets stable. Planning cannot certify codec availability or the final pixels.

## Compare observed frames

Replace `diff.equal`, `diff.status === "equal"` and checks for an empty changes array with a switch on `diff.status`. Inspect `diff.scope` for the fields and thresholds compared. For a specific drawing revision or an encoded delivery, see [checkEdit and openMovie](api.md#check-a-revision-and-inspect-the-delivered-movie).

| Status | Meaning |
| --- | --- |
| `unchanged-at-samples` | All requested pairs were comparable and no tracked change crossed the thresholds. |
| `changed` | Coverage was complete and at least one tracked property changed. |
| `incomplete` | Examine `missing` and any observed `changes`. Resample before accepting the edit. |

Use `timePairs: [{ before: 1, after: 1.5 }]` for intended retiming. Use `normalizeCanvas: true` only when mapping after-bounds into before-pixels is meaningful. Distinguish repeated visible entities with stable IDs. Keep missing frames separate from an entity absent on an observed frame. Older inspections without a sample schedule need to be regenerated.

`expectMedia(diff)` throws on incomplete evidence. Chain `toHaveMoved("station")` and `toHavePreservedPosition("ship")` to check visible bounds. `mountTrajectoryReview` accepts a seek callback, two optional overlay elements and a host-owned source action. Call the returned teardown function when replacing the review. See [the working adapter](../examples/sdk-review/review.ts). Sampled geometry cannot establish pixel equality or human approval.

## Playback and capture

Use the passive player for presentation. Leave capture outside the initial player bundle.

```ts
import { createDomPlayer } from "@foxworth/superimg/player";

const player = createDomPlayer<typeof cover>({
  container: "#preview", fit: "contain",
  onFrameAccepted({ frame, facts }) { console.log(frame, facts); },
});
await player.load(cover);
await player.update({ data: edit });
const accepted = player.acceptedFrame;
if (accepted) {
  const { captureFrame } = await import("@foxworth/superimg/browser-export");
  const png = await captureFrame(accepted, { scale: 2, smoothing: false });
}
player.dispose();
```

Use `ctx.report` in render for frame facts. A committed load has its own generation. Superseded renders do not publish facts. Capture repaints the selected static composition and requires its linked assets to remain available. Embedded video and iframes are rejected.

React Player supports controlled `playing`, `suspended`, `fit`, `reducedMotion`, `reducedMotionFrame`, `aria-label`, `onReadyChange` and `onFrameAccepted`. Use `ref.current?.acceptedFrame` to select a frame. Client-only functions require a client component. Server Components can render `MediaFrame`.

## Editing and projection

- Use `DataOf<typeof cover>` for controls plus extra data, or `InferInputs<typeof controls>` for the schema. Declared inputs are validated at definition, review and player boundaries. Validate your extra application fields separately. Native bindings preserve wire values when identifiers collide.
- With `@foxworth/superimg/transcript`, replace separate mapping and caption calls with `projectMappedCaptions(doc, createKeptRangeMap(doc.source, ranges))`. Read `map`, `durationSeconds`, `spans`, `cues`, `removedIds` and `unmappedIds`. Preserve each span's granularity.
- From `/stdlib`, use `sourceTime(t, { offset, duration, sourceDuration })` for imported footage. Keep speech on presentation time. Use `DirectorClip` for the clip type and `env(window, t, { enter: { seconds: 0.5, ease: "easeOutCubic" }, exit: { seconds: 0.35, ease: "easeInCubic" }, combine: "multiply" })` for overlapping fades.
- Supply measured widths for brand typography. With `svgMath` from `/stdlib`, call `svgMath.fitText(title, box, { measurer, fontFamily: "Inter", minSize: 18, maxSize: 40 })`. The supplied `measurer.measure(text, request)` returns width, ascent, descent and an exactness flag named `exact`. For a nonempty title, an empty `lines` array means even the minimum size overflowed. Surface that state to the editor.

## Host integration

```ts
import { prepareSource } from "@foxworth/superimg-node/source";

const draft = await prepareSource(root, "scene.media.ts", {
  kind: "singular", preview: true,
  overrides: { "title.ts": 'export const text = "Proposed title";' },
});
const { ir, sourceHashes, browserBundleCode } = draft;
const browser = draft.resources.forBrowser();
const runtime = draft.resources.forRuntime();
await draft.dependencies.verify();
```

Use a trusted project and an existing imported JS or TS file. Preview requires self-contained ESM. The browser module and IR share captured source inputs. The dependency check covers recorded linked files. The host owns project access, project-wide revision checks, URL availability and applying any edits. Preview leaves the original files alone.

Use `@foxworth/superimg/display-list` for lowering, binary encoding, validation and SVG projection. Review validation warnings for video placeholders, effects and lowering issues before displaying an SVG. Keep hit-region budgets and backend-specific policy in the host. The [Swift package guide](../packages/superimg-swift/README.md) covers bundle loading, typed patches, viewport-aware hit testing and player export.

## Server posters and timeline data

In 0.4, framework payloads omit `media` by default. When you already know the canvas dimensions, a poster needs no frame analysis.

```ts
import { createServerPayload } from "@foxworth/superimg/next";

const poster = createServerPayload(
  { sourceId: "dock", width: 512, height: 320, durationSeconds: 600 },
  { imageUrl: "/dock.png", alt: "Ship at the station" },
);
```

If a client reads `payload.media`, change `createServerPayload(ir)` to `createServerPayload(ir, { includeMedia: true })`. This requires a resolved MediaIR. The same default and option apply to Astro’s `buildShellPayload` and both React Router and TanStack Start’s `loaderPayload`. Passing an already resolved IR still incurs the cost of resolving it.

An export job now reads each asset URL once across its targets. Starting a new job reads the URL again. Use distinct URLs when variants need different bytes.

For Android callers that supply a path cache to `DisplayListAndroidRenderer.drawFrame`, replace the mutable map with `BoundedReuseCache<String, Path>(256)`. The Compose player and MediaCodec exporter manage their own caches.

## Update imports

Run the codemod from this checkout with dependencies installed. Review the dry run before applying it.

```sh
node scripts/migrate-04.mjs path/to/consumer/src
node scripts/migrate-04.mjs --write path/to/consumer/src
```

| Earlier import | 0.4 |
| --- | --- |
| root `sequence` | `/compose` |
| `/interactive/define`, `/interactive/player` | `/interactive` |
| `/player/dom` | `/player` |
| `/react/interactive` | `/react` |
| `/runtime/describe` | `/runtime/html` for media descriptions and `/inspection` for inspection helpers |

Review unscoped packages, generated source strings and ambiguous re-exports manually. For deck playback import `defineDeck` and `isDeck` from `@foxworth/podium` and `mountDeck` from `@foxworth/podium/player`. After `const view = mountDeck(container, deck)`, await `view.session.ready`, attach `view.inspection`, preserve `view.session.getState().currentId` across reloads and call `view.dispose()` on teardown. Check the Podium peer range before upgrading.

SuperImg uses Boundary 0.5. Remove `@foxworth/harness` from your dependencies and import from `@foxworth/boundary/harness` instead. Install one copy of Boundary for the whole application. Hosts using `@foxworth/superimg-node/daemon` should also check their grants. Harness no longer accepts a caller's own claim that the owner confirmed an operation, so grants can't run `media.export` and the `exporter` preset is gone. Run exports as the owner.

Review CLI interaction callers against `@foxworth/superimg-interactions`. The Node `/plugins` entry requires `@foxworth/boundary@^0.5.0` and `@foxworth/sigil@^0.5.0-rc.5` alongside the matching SDK. Sigil no longer includes a Bare runtime, so replace `runtime: "bare"` with `runtime: { command, transportModule }` pointing to your own Bare executable and transport module. Author sealed transforms with `@foxworth/superimg-node/plugin-authoring`; its `ask` constructors fix edit proposals to request mode and `SuperImgPluginAsk` is derived from them with `AskOf`. Inline plugin `source` now builds as a single guest file (`imports: "guest-only"`, only static `@foxworth/sigil/mod` imports); pass `imports: "project"` or use `entryPath` for project-relative imports. A guest-only `source` may also import exactly the host modules listed in `helpers` (paths resolve from `projectRoot`; a custom list replaces the SDK default, so add `"@foxworth/sigil/mod": true` to keep it) and can be wrapped by an `adapter: { path, export }`. Formatted receipts include the bundle's SHA-256 fingerprint. Runners use managed temporary images (`imageRoot` sets their parent; `imageDir` keeps a caller-owned persistent directory). Transform results attribute proposals through Sigil's validated `proposalRef` (`id` + `proposalDigest`) and report proposals without one in `unattributedProposals`. `verifyPluginStateless` calls take `{ fn, input }`. Stateful plugins realize `step` (`defineStep` from `/plugin-authoring`): `host.stepPlugin(id, { scope, event, shouldCommit? })` runs the export, its asks and the state commit in one Sigil `runLocked` turn per scope, so concurrent steps on a scope never lose an update. `getPluginState`, `restorePluginState` and `clearPluginState` manage per-scope state, `maxStateBytes` caps it, and `inspectorView` receives the scope's committed `state`. Persisting state across restarts stays with the host.
