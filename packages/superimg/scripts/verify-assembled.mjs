#!/usr/bin/env node

import { readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const required = [
  "dist/pixel.js",
  "dist/pixel.d.ts",
  "dist/charts.js",
  "dist/charts.d.ts",
  "dist/index.js",
  "dist/index.d.ts",
  "dist/stdlib.js",
  "dist/stdlib.d.ts",
  "dist/stdlib-rough.js",
  "dist/stdlib-rough.d.ts",
  "dist/stdlib-date.js",
  "dist/stdlib-date.d.ts",
  "dist/stdlib-code.js",
  "dist/stdlib-code.d.ts",
  "dist/stdlib-viz.js",
  "dist/stdlib-viz.d.ts",
  "dist/stdlib-katex.js",
  "dist/stdlib-lottie.js",
  "dist/stdlib-mermaid.js",
  "dist/stdlib-katex.d.ts",
  "dist/stdlib-lottie.d.ts",
  "dist/stdlib-mermaid.d.ts",
  "dist/scene.js",
  "dist/scene.d.ts",
  "dist/compose.js",
  "dist/compose.d.ts",
  "dist/arrange.js",
  "dist/arrange.d.ts",
  "dist/code.js",
  "dist/code.d.ts",
  "dist/review.js",
  "dist/review.d.ts",
  "dist/native-surface-imports.d.ts",
  "dist/internal/native-surface-browser.js",
  "dist/runtime.d.ts",
  "dist/runtime.node.js",
  "dist/runtime.browser.js",
  "dist/browser-export.js",
  "dist/browser-export.d.ts",
  "dist/browser-export.react-server.js",
  "dist/browser-export.react-server.d.ts",
  "dist/runtime.edge.js",
  "dist/runtime/html.js",
  "dist/runtime/html.d.ts",
  "dist/player.js",
  "dist/player.d.ts",
  "dist/interactive.js",
  "dist/interactive.d.ts",
  "dist/react/index.js",
  "dist/react/index.d.ts",
  "dist/frameworks/next.js",
  "dist/frameworks/next.d.ts",
  "dist/frameworks/next.react-server.js",
  "dist/frameworks/astro.js",
  "dist/frameworks/astro.d.ts",
  "dist/frameworks/react-router.js",
  "dist/frameworks/react-router.d.ts",
  "dist/frameworks/tanstack-start.js",
  "dist/frameworks/tanstack-start.d.ts",
  "dist/frameworks/docusaurus.js",
  "dist/frameworks/docusaurus.d.ts",
  "dist/ir.js",
  "dist/ir.d.ts",
  "dist/ir/schema/media-ir.json",
  "dist/assets/fonts/Inter-400.ttf",
  "dist/assets/fonts/Inter-500.ttf",
  "dist/assets/fonts/Inter-700.ttf",
  "dist/assets/fonts/JetBrainsMono-400.ttf",
  "dist/assets/fonts/JetBrainsMono-700.ttf",
  "dist/assets/fonts/JetBrainsMono-400-Italic.ttf",
  "dist/assets/fonts/OFL.txt",
  "dist/assets/resvg/index_bg.wasm",
  "dist/platform-manifest.json",
];

const missing = required.filter(
  (path) => !statSync(join(root, path), { throwIfNoEntry: false })?.isFile(),
);

const forbidden = [
  "dist/runtime.node.d.ts",
  "dist/runtime.browser.d.ts",
  "dist/runtime.edge.d.ts",
].filter(
  (path) => statSync(join(root, path), { throwIfNoEntry: false })?.isFile(),
);

if (missing.length > 0) {
  throw new Error(`Assembled superimg package is incomplete:\n- ${missing.join("\n- ")}`);
}
if (forbidden.length > 0) {
  throw new Error(
    `Assembled superimg package contains condition-specific runtime declarations:\n- ${forbidden.join("\n- ")}`,
  );
}

const useClientEntries = [
  "dist/react/index.js",
  "dist/react/compile.js",
  "dist/frameworks/next.js",
];
const missingUseClient = useClientEntries.filter((path) => {
  const firstLine = readFileSync(join(root, path), "utf8").split("\n", 1)[0]?.trim();
  return firstLine !== '"use client";' && firstLine !== "'use client';";
});
if (missingUseClient.length > 0) {
  throw new Error(
    `Client React entries must begin with "use client"; on line 1:\n- ${missingUseClient.join("\n- ")}`,
  );
}

console.log(`Verified assembled superimg package (${required.length} required artifacts, ${useClientEntries.length} "use client" entries).`);
