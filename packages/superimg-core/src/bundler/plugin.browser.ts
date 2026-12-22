//! Browser-side superimg bundler plugin (@rolldown/browser).
//! No node:* imports — virtual modules are filled from a build-time map
//! (see scripts/build-browser-virtuals.mjs → .generated/browser-virtuals.ts).

import { BROWSER_VIRTUAL_MODULES } from "../../.generated/browser-virtuals.js";
import {
  buildSuperimgPlugin,
  type BundledStdlibSubpath,
} from "./plugin.shared.js";

const SUPERIMG_VIRTUAL = "\0superimg-virtual";
const SUPERIMG_INTERACTIVE = "\0superimg-interactive";
const SUPERIMG_COMPOSE = "\0superimg-compose";

const BUNDLED_STDLIB_VIRTUAL: Record<BundledStdlibSubpath, string> = {
  ".": "\0stdlib-barrel",
  arrange: "\0stdlib-arrange",
  scene: "\0stdlib-scene",
  code: "\0stdlib-code",
  "code-studio": "\0stdlib-code-studio",
  cue: "\0stdlib-cue",
  text: "\0stdlib-text",
  pixel: "\0stdlib-pixel",
  charts: "\0stdlib-charts",
};

export function createSuperimgPlugin() {
  return buildSuperimgPlugin({
    resolveSuperimg: () => SUPERIMG_VIRTUAL,
    resolveInteractive: () => SUPERIMG_INTERACTIVE,
    resolveCompose: () => SUPERIMG_COMPOSE,
    resolveStdlibSubpath(sub) {
      if (sub.startsWith("pack/")) {
        const id = "\0stdlib-" + sub;
        return id in BROWSER_VIRTUAL_MODULES ? id : null;
      }
      if (sub in BUNDLED_STDLIB_VIRTUAL) {
        return BUNDLED_STDLIB_VIRTUAL[sub as BundledStdlibSubpath];
      }
      return null;
    },
    load(id) {
      return BROWSER_VIRTUAL_MODULES[id] ?? null;
    },
  });
}
