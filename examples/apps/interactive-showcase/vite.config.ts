import { defineConfig } from "vite";

export default defineConfig({
  server: {
    fs: { allow: ["../../.."] },
    allowedHosts: [".ts.net"],
  },
  preview: {
    allowedHosts: [".ts.net"],
  },
});
