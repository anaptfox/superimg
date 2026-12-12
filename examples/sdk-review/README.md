# Review one headline across four covers

From the repository root, build the SDK with `just build-render`, then start the demo with `pnpm exec vite examples/sdk-review`. Run `node examples/sdk-review/browser.mjs` for the headless Chromium check.

Open **headline** under **Square / Night** and select the overlap. Both players seek to the sampled frame. The outlines show the headline and edition stamp before and after the edit. Choose **#headline** to focus the draft field. **Try “Night crossing”** applies a shorter headline in memory and repeats the checks at 0s and 1s.

- [cover.ts](cover.ts) defines one video and uses `planOutputs` to expand two sizes and two variants.
- [review.ts](review.ts) matches the planned pairs by edition and variant, compares their trajectories, checks three invariants and mounts the navigator next to the players.
- [browser.mjs](browser.mjs) exercises selection, overlays, source navigation and correction.

A pass means the stamp kept its position and the sampled entity bounds show no new clipping or overlap. The headline still changes. Text bounds use estimated font metrics in this demo. Inspect the actual artwork before publishing.
