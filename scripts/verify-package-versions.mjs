#!/usr/bin/env node

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const PUBLIC_PACKAGES = [
  { name: "@foxworth/superimg", path: "packages/superimg/package.json" },
  { name: "@foxworth/superimg-cli", path: "packages/superimg-cli/package.json" },
  { name: "@foxworth/superimg-node", path: "packages/superimg-node-public/package.json" },
  { name: "@foxworth/superimg-interactions", path: "packages/superimg-interactions-public/package.json" },
];

const versions = PUBLIC_PACKAGES.map((pkg) => ({
  ...pkg,
  version: JSON.parse(readFileSync(join(root, pkg.path), "utf8")).version,
}));

const expected = versions[0].version;
const mismatched = versions.filter((pkg) => pkg.version !== expected);

if (mismatched.length > 0) {
  const summary = versions.map((pkg) => `${pkg.name}=${pkg.version}`).join(", ");
  throw new Error(`Ship-together version mismatch: ${summary}`);
}

console.log(`Ship-together package versions match across all ${versions.length} public packages (${expected}).`);
