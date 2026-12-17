// Only web integration tests use this runner. Loading dev tools from outside
// the workspace keeps native builds and consumers independent of a browser.
import { isAbsolute } from "node:path";
import { pathToFileURL } from "node:url";

async function externalModule(key) {
  const file = process.env[key];
  if (!file || !isAbsolute(file)) throw new Error(`Set ${key} to the absolute path of the external WebKit test module. See tooling/benchmarks/README.md.`);
  return import(pathToFileURL(file).href);
}

export async function launchWebKit(options = { headless: true }) {
  const { webkit } = await externalModule("SUPERIMG_WEBKIT_DRIVER");
  if (typeof webkit?.launch !== "function") throw new TypeError("The external driver must export webkit.launch()");
  return webkit.launch(options);
}

export async function webKitProvider() {
  const { provider } = await externalModule("SUPERIMG_WEBKIT_PROVIDER");
  if (typeof provider !== "function") throw new TypeError("The external Vitest module must export provider()");
  return provider();
}
