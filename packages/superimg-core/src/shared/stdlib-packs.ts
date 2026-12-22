//! Shared by the synchronous HTML builder and the lazy player loader.
//! Helpers arrive from the host. This module must have no runtime imports.
import type { StaticStdlib } from "./stdlib.js";

/** Synchronous optional pack whose exports are installed into an edge stdlib. */
export type EdgeStdlibPack =
  | ({ readonly capability: "rough" } & StaticStdlib["svg"]["rough"])
  | ({ readonly capability: "date" } & StaticStdlib["date"])
  | ({ readonly capability: "code" } & StaticStdlib["code"])
  | ({ readonly capability: "viz" } & typeof import("@superimg/stdlib/viz/base"))
  | ({ readonly capability: "mermaid" } & typeof import("@superimg/stdlib/viz/mermaid"))
  | ({ readonly capability: "lottie" } & typeof import("@superimg/stdlib/viz/lottie"))
  | ({ readonly capability: "katex" } & StaticStdlib["viz"]["katex"]);

export function installPack(target: StaticStdlib, pack: EdgeStdlibPack) {
  switch (pack.capability) {
    case "rough": target.svg.rough = pack; break;
    case "date": target.date = pack; break;
    case "code": target.code = pack; break;
    case "viz": {
      const { capability, ...helpers } = pack;
      Object.assign(target.viz, helpers);
      break;
    }
    case "mermaid": target.viz.mermaid = pack.mermaid; break;
    case "lottie":
      Object.assign(target.viz, {
        lottie: pack.lottie, lottieApi: pack, lottieDurationFrames: pack.durationFrames,
        lottieDurationSeconds: pack.durationSeconds, LOTTIE_VERSION: pack.LOTTIE_VERSION,
        LOTTIE_MODULE_LIGHT: pack.LOTTIE_MODULE_LIGHT, LOTTIE_MODULE_FULL: pack.LOTTIE_MODULE_FULL,
      });
      break;
    case "katex":
      Object.assign(target.viz, {
        katex: pack, katexCss: pack.css, equation: pack.equation,
        equationSteps: pack.equationSteps, equationMatch: pack.equationMatch,
        parseEquationSteps: pack.parseEquationSteps,
      });
      break;
    default: throw new TypeError("Unknown SuperImg stdlib pack");
  }
}

