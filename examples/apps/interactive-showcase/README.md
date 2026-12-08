# Interactive Showcase Studio

A lightweight vanilla TypeScript + Vite browser shell mounting `createDomPlayer()` over all three flagship showcase pieces (**Lantern Fox**, **Packet Flow**, and **Field Note**):

- **Auto-generated Live Inputs:** Reads `player.getInputSchema()` / `getInputs()` and wires sliders, toggles, selects, color pickers, and trigger buttons directly to `setInput()` and `fireTrigger()`.
- **Entity Hit-Testing & Pointer Triggers:** Wires `bindEntityTrigger()`, `onEntityClick("*")`, and live hover `hitTest(normX, normY)` back to each entity's `sourceRef` / `semantic.origin`.
- **Multi-Aspect & Reduced-Motion Switching:** Switch between `16:9`, `1:1`, and `9:16` canvases or toggle `player.setReducedMotion()` live without reloading the page.

## Run locally

```bash
pnpm --filter superimg-example-interactive-showcase dev
pnpm --filter superimg-example-interactive-showcase build
```
