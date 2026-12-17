import { webKitProvider } from "../../scripts/webkit-runner.mjs";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { conditions: ["browser", "import"] },
  test: {
    include: ["src/browser.test.ts", "src/pixel.browser.test.ts", "src/pixel-inspector.browser.test.ts"],
    browser: {
      enabled: true,
      provider: await webKitProvider(),
      instances: [{ browser: "webkit" }],
      headless: true,
      traceView: {
        enabled: process.env.SUPERIMG_TRACE_VIEW === "1",
        recordCanvas: true,
        inlineImages: true,
      },
    },
    server: {
      deps: { inline: ["@foxworth/superimg"] },
    },
  },
});
