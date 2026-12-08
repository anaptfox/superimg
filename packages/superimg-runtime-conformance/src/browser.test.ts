import { init, type InitOptions, type Runtime } from "@foxworth/superimg/runtime";
import type { FontDeclaration } from "@superimg/types";
import inter400Url from "../../superimg-core/assets/fonts/Inter-400.ttf?url";
import inter500Url from "../../superimg-core/assets/fonts/Inter-500.ttf?url";
import inter700Url from "../../superimg-core/assets/fonts/Inter-700.ttf?url";
import jbMono400Url from "../../superimg-core/assets/fonts/JetBrainsMono-400.ttf?url";
import jbMono700Url from "../../superimg-core/assets/fonts/JetBrainsMono-700.ttf?url";
import jbMono400ItalicUrl from "../../superimg-core/assets/fonts/JetBrainsMono-400-Italic.ttf?url";
import { registerRuntimeConformance } from "./contract.js";

async function fontFace(
  family: string,
  weight: number,
  style: "normal" | "italic",
  url: string,
): Promise<FontDeclaration> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load bundled ${family} ${weight} from ${url}`);
  return { family, weight, style, src: new Uint8Array(await response.arrayBuffer()) };
}

const defaultFonts = Promise.all([
  fontFace("Inter", 400, "normal", inter400Url),
  fontFace("Inter", 500, "normal", inter500Url),
  fontFace("Inter", 700, "normal", inter700Url),
  fontFace("JetBrains Mono", 400, "normal", jbMono400Url),
  fontFace("JetBrains Mono", 700, "normal", jbMono700Url),
  fontFace("JetBrains Mono", 400, "italic", jbMono400ItalicUrl),
]);

registerRuntimeConformance({
  name: "browser",
  providerCollections: false,
  // Vitest's browser server does not expose the assembled runtime's relative
  // font URLs, so the harness fetches the same TTF bytes and passes them in.
  init: async (options?: InitOptions): Promise<Runtime> => init({
    ...options,
    defaultFonts: await defaultFonts,
  }),
});
