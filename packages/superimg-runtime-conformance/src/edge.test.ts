import { describe, expect, it } from "vitest";
import { Html, image, googleFont } from "@foxworth/superimg";
import { init, type InitOptions, type Runtime } from "@foxworth/superimg/runtime";
import { renderToHtml } from "@foxworth/superimg/runtime/html";
import type { FontDeclaration } from "@superimg/types";
import inter400 from "../../superimg-core/assets/fonts/Inter-400.ttf";
import inter500 from "../../superimg-core/assets/fonts/Inter-500.ttf";
import inter700 from "../../superimg-core/assets/fonts/Inter-700.ttf";
import jbMono400 from "../../superimg-core/assets/fonts/JetBrainsMono-400.ttf";
import jbMono700 from "../../superimg-core/assets/fonts/JetBrainsMono-700.ttf";
import jbMono400Italic from "../../superimg-core/assets/fonts/JetBrainsMono-400-Italic.ttf";
import { registerRuntimeConformance } from "./contract.js";

function fontFace(
  family: string,
  weight: number,
  style: "normal" | "italic",
  bytes: ArrayBuffer,
): FontDeclaration {
  return { family, weight, style, src: new Uint8Array(bytes) };
}

const defaultFonts = [
  fontFace("Inter", 400, "normal", inter400),
  fontFace("Inter", 500, "normal", inter500),
  fontFace("Inter", 700, "normal", inter700),
  fontFace("JetBrains Mono", 400, "normal", jbMono400),
  fontFace("JetBrains Mono", 700, "normal", jbMono700),
  fontFace("JetBrains Mono", 400, "italic", jbMono400Italic),
];

registerRuntimeConformance({
  name: "edge",
  providerCollections: false,
  init: (options?: InitOptions): Promise<Runtime> => init({ ...options, defaultFonts }),
});

describe("pure HTML runtime", () => {
  it("renders an authored value synchronously inside workerd", () => {
    const media = image({
      size: { width: 64, height: 32 },
      fonts: [googleFont("Inter:wght@400")],
      render: () => Html({ html: "<main>workerd html</main>" }),
    });
    expect(renderToHtml({ media })).toContain("workerd html");
  });
});
