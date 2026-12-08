# Field Note Studio — Zero-Coupling Genre Compiler & Agent Revision Loop

Demonstrates the architectural seam unique to SuperImg: authoring a vertical genre framework (~130 lines) cleanly above the kernel with zero domain knowledge in SuperImg core.

- **Genre Compiler (`compiler.ts`):** Compiles plain ~12-line `.note.json` editorial specs into native-portable multi-aspect `VideoDefinition`s with `trim*` ink divider rules, `feather` ambient spotlight, typed `defineInputs()`, and exact `.note.json` provenance (`entity`, `sourceRef`, `semantic.origin`).
- **Media Lib & Sigil Data Pack (`field-note-lib.ts` + `superimg.config.ts`):** Registers a zero-code Layer-1 Sigil `theme-tokens` + `motion-taste` pack and a custom editorial `CraftCritic` via `defineMediaLib()` + `defineConfig({ libs })`.
- **Causal Revision Proof (`verify.ts`):** Loads `superimg.config.ts` via `prepareProjectExtensions()`, runs `verify({ critics, contactSheet: true })`, constructs a designer `SpatialPin` + `OriginPatchProposal` on `note-metric-card`, compiles the revised `.note.json`, and verifies via `diffTrajectories()` that **only `note-metric-card` moved (`+28px`) while `note-headline` and `note-summary` stayed 0px moved**.

## Commands

```bash
just cli check examples/showcase/field-note-studio/field-note.media.ts --craft --target native
just cli inspect examples/showcase/field-note-studio/field-note.media.ts --review
pnpm exec tsx examples/showcase/field-note-studio/verify.ts
```
