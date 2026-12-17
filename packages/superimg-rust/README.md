# SuperImg Rust sampler

Load a trusted prepared scene once and borrow its SIDL v1 display list for each frame. Use one scene instance per concurrent playback context.

```rust
use superimg_rust::{Inputs, Scene};

fn sample(program: &[u8]) -> Result<Vec<u8>, String> {
    let mut scene = Scene::from_json(program)?;
    let bytes = scene.sample("default", 0, &Inputs::new())?;
    Ok(bytes.to_vec())
}
```

Pass the borrowed slice directly to a decoder when it can consume the frame before the next sample. Copy the bytes only when they must outlive the borrow. Omitted numeric inputs use their declared defaults on every call. To replay state changes, use `sample_with_events` with the complete, frame-ordered event history. The sampler applies events through the requested frame, including events on that frame. Supply the preset name alone. The active state selects its prepared variant automatically.

The loader checks the SIDL header and binding ranges. It relies on the compiler to identify valid floating-point fields in the binary payload. It does not decode or validate arbitrary SIDL content.

## File-based check

From this directory run `cargo run --example sample -- program.json requests.json output.bin`. A request file contains a JSON array.

```json
[{"variant":"default","frame":0,"inputs":{},"events":[]}]
```

Each result is a little-endian 32-bit byte count followed by its SIDL bytes. Invalid requests fail the batch before the example writes the output file.

## Compile an existing video

Run `just build-render` from the repository root. The experimental Node compiler executes trusted authoring code during preparation. Rust playback needs only the resulting JSON and the host's existing SIDL v1 renderer. Assets such as video clips remain the host's responsibility.

```sh
node packages/superimg-rust/compile.mjs examples/apple-swiftui-demo/scene/LaunchCard.media.ts
```

The driver creates a sibling `LaunchCard.prepared.json` and refuses to overwrite it. An optional second argument is a JSON file containing the options below. Without options the compiler prepares the sample data as a single preset named `default`. Timeline motion and supported triggers remain active. Declare each numeric input that should remain live.

```json
{
  "text": { "headline": "headline" },
  "inputs": { "speed": { "min": 0.25, "max": 2.5, "default": 1 } },
  "variants": {
    "default": {},
    "offline": { "showVideo": false, "headline": "Offline" }
  }
}
```

The workspace Node library exposes the same operation through `compilePreparedScene(entryPath, options)` from `@superimg/core/bundler`. Serialize the returned object with `JSON.stringify`. A sample request with a trigger looks like this.

```json
[{"variant":"offline","frame":45,"text":{"headline":"Live title"},"inputs":{"speed":1.3},"events":[{"frame":30,"trigger":"tap:cta"}]}]
```

## Scope and qualification

The compiler looks for numeric expressions in the render function of a directly exported video. It supports local constants, arithmetic, selected Math functions, frame time, numeric data and numeric state values. It uses each encoded frame at default inputs, additional numeric probes and trigger traces to match expressions to changing SIDL fields. It checks offsets by re-encoding a single changed field and compares reconstructed bytes with each observation. For responsive scenes, this check normalizes resolved bounds and text lines to their base values. The separate Rust parity test compares the complete recomputed bytes. Ambiguous bindings or observed changes that cannot be represented stop compilation. Memory use scales with the sampled display lists for one preset.

Each preset and reachable state has a separate base frame. The runtime handles frame-ordered trigger transitions with linear or ease-out cubic interpolation, including interruption. Numeric inputs must stay in range. Recompile to add new layout or asset presets. Looping and step-based scenes, transition predicates and arbitrary JavaScript callbacks are outside the supported execution model.

This is sample-based verification. Untested input combinations, branches and event timings can still diverge. Before using a new scene, compare representative requests with the JS runtime, especially near thresholds and transition boundaries. Run the tracked cross-language gate from the repository root after building.

```sh
cargo test --locked --manifest-path packages/superimg-rust/Cargo.toml
node packages/superimg-rust/tests/parity.mjs
```

The gate compiles Pulse, LaunchCard, a stacked text fixture, a responsive grid and an animated lower third with Inter metrics, samples them through the Rust example, and compares each length-prefixed result with the original runtime. Pass an existing scratch directory as its last argument to retain the programs, requests and both output streams.

## Live text and layout

The compiler's `text` object maps data keys to plain Text element IDs. During preparation it probes each mapping for a fixed wrapping width and identifies following elements whose vertical positions track the change in text height. The Rust sampler recomputes line breaks, alignment, baseline positions, box dimensions and those vertical shifts. It rebuilds the string table in display order so repeated strings and variable-length references remain valid. Omit the override on a later call to return to the prepared text.

Use `Scene::sample_with_text` with a string map after the events slice, or `Scene::sample_json` with the request format above. Unregistered keys fail. The [Swift actor](../superimg-swift/README.md) and [Kotlin JNI wrapper](../superimg-kotlin/README.md) expose these requests through the [C ABI](include/superimg.h).

## Font metrics and responsive layout

To try the responsive example, compile [prepared-layout.media.ts](../superimg-runtime-conformance/src/fixtures/prepared-layout.media.ts) with these options. Font paths resolve relative to the media file.

```json
{
  "reflow": true,
  "text": {"title":"title","price":"price","detail":"detail"},
  "fonts": [
    {"family":"Inter","weight":400,"path":"../../../superimg-core/assets/fonts/Inter-400.ttf"},
    {"family":"Inter","weight":700,"path":"../../../superimg-core/assets/fonts/Inter-700.ttf"}
  ]
}
```

```json
[{"variant":"default","frame":0,"viewport":{"width":320,"height":420},"text":{"title":"Fresh pears and apples from the orchard"}}]
```

The compiler reads local font files and exports the same Unicode advances, missing-glyph widths, vertical metrics and legacy kerning pairs used by SuperImg's JavaScript measurer. An unmatched live text family fails preparation when fonts are supplied. Without supplied fonts the existing 0.55 em estimate remains available. The program carries measurement tables. Install or register the corresponding faces in the rendering host for matching glyphs. These metrics do not implement OpenType shaping, GPOS, ligatures or bidirectional layout.

With `reflow`, Rust recomputes nested Frame and Stack boxes on viewport and text changes. Supported primitives are Frame, Stack, Spacer and plain Text. Use stable unique IDs for painted elements and text. Use fill dimensions on the root to follow the requested viewport. Fixed dimensions retain their authored size. Rows, columns, padding, gaps, alignment, fill distribution, aspect ratios and equal-width grids use the reference layout rules. The loader checks the default layout against the original frame. Omit the viewport to restore the authored canvas.

## Animated responsive layout

The [lower third](../../examples/apple-swiftui-demo/scene/LowerThird.media.ts) adapts the marketing overlay for the supported native primitives. Run this from the repository root after building.

```sh
node packages/superimg-rust/compile.mjs examples/apple-swiftui-demo/scene/LowerThird.media.ts examples/apple-swiftui-demo/scene/LowerThird.options.json
```

Sample the resulting program at any frame from 0 through 119. This request changes the speaker copy, viewport and horizontal inset during the entrance.

```json
[{"variant":"default","frame":12,"viewport":{"width":320,"height":420},"inputs":{"inset":16},"text":{"name":"Alexandra Rivera","title":"Director of Engineering, Acme Corp"}}]
```

With `reflow: true`, Rust evaluates numeric constraints before measuring text and placing siblings. Animate fixed width or height, Frame x/y, padding (including individual sides), Stack gap, aspect ratio or Text maxWidth. Numeric expressions can use live inputs. For director easing outside the expression subset, the compiler can store one number per frame for a constraint or fixed-width opacity field when all numeric probes agree at each frame. These tracks require a finite clock without a state machine. Storage grows with frame count and the number of tracked fields. Seeking re-evaluates the requested frame independently.

Keep the tree and painted operation order stable within each preset and state. Avoid opacity reaching zero (the operation disappears) or crossing between one and fractional values (the encoded field changes size). Use constraints for responsive geometry. Changing grid column counts, switching from fixed to fill, raw CSS transforms, anchors, rich runs and animated typography are unsupported. Viewport and text probes can detect some JavaScript branches but cannot prove arbitrary combinations. The original fixed-box mode remains available for direct vertical shifts.

## Responsive transforms and compositing

Choose one sizing policy when preparing a program.

- Use `reflow: true` for a responsive tree. Give each moving or clipping container an ID. Rust resolves the new boxes, then composes nested motion around each box center using `motion.x`, `motion.y`, `motion.scale` and `motion.rotate` in degrees. It rebuilds world-space clips for `overflow: "hidden"` with optional fixed radius. As in the JavaScript renderer, a rotated clip uses its axis-aligned bounding rectangle. Masks remain local to their painted operation. See the [nested motion fixture](../superimg-runtime-conformance/src/fixtures/prepared-transforms.media.ts).
- Use `fit: "contain"` or `fit: "cover"` for a composition authored in fixed canvas coordinates. Contain centers the entire canvas with spare space on one axis. Cover fills the target and crops the excess. This preserves authored line widths, local masks, rich text runs, vectors, shadows, blend modes and video timing. The host draws into the requested viewport and supplies video frames. Long headlines can still exceed a fixed text slot. Omit the viewport for original coordinates.

Compile the original [LaunchCard](../../examples/apple-swiftui-demo/scene/LaunchCard.media.ts) with the demo options from the repository root.

```sh
node packages/superimg-rust/compile.mjs examples/apple-swiftui-demo/scene/LaunchCard.media.ts examples/apple-swiftui-demo/scene/LaunchCard.options.json
```

The following request fits 960 × 540 into 640 × 480 with 60 pixels above and below the artwork. Pass viewport coordinates to hit testing without applying another fit transform. Bind the demo video provider to `clips/broll.mp4` to paint the video slot.

```json
[{"variant":"default","frame":50,"events":[{"frame":30,"trigger":"tap:cta"}],"viewport":{"width":640,"height":480}}]
```

The parity test compares fitted output with a centered affine transform applied to the original JavaScript display list. For responsive trees it renders the JavaScript composition directly at each target size. Linear coefficients retain full precision, so trigonometric differences between platforms can affect byte comparisons at untested angles.

## Sampling benchmark

After compiling LaunchCard with the demo options above, run this command from the repository root.

```sh
cargo run --locked --release --manifest-path packages/superimg-rust/Cargo.toml --example playback -- examples/apple-swiftui-demo/scene/LaunchCard.prepared.json
```

The example checks each frame against a fresh sampler, warms one pass, then measures 100 passes of the 180-frame timeline. It reports p50 and p95 latency and allocator calls (including reallocations) per frame. The typed API receives existing inputs. The JSON API parses pre-encoded requests, matching the input to the native bridge. Timing includes allocation counting and excludes loading, host-side request encoding, SIDL decoding and rendering.

Each eligible fixed-canvas variant reuses its most recent rewritten output when viewport and text match. The sampler evaluates motion on every frame and updates the corresponding numeric fields at their new offsets. Changes to text or viewport require a rewrite. Reflow trees and bindings inside recomputed fields take the full layout path. The `fit+title` case holds the same headline override for all frames, so it measures steady playback after an edit.

The [Apple demo benchmark](../../examples/apple-swiftui-demo/README.md#compare-rust-and-javascriptcore-playback) also includes Swift decoding and Metal texture generation.
