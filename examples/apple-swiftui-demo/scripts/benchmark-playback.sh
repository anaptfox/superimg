#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../.."
demo=examples/apple-swiftui-demo
rust=packages/superimg-rust
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
node --input-type=module - "$demo/scene" "$scratch/card.json" <<'JS'
import { readFileSync, writeFileSync } from "node:fs";
import { compilePreparedScene } from "./packages/superimg-core/dist/bundler.js";

const [, , dir, target] = process.argv;
const options = JSON.parse(readFileSync(dir + "/LaunchCard.options.json", "utf8"));
writeFileSync(target, JSON.stringify(await compilePreparedScene(dir + "/LaunchCard.media.ts", options)));
JS
cargo build --release --locked --manifest-path "$rust/Cargo.toml" --lib --example playback
target=${CARGO_TARGET_DIR:-"$PWD/$rust/target"}
"$target/release/examples/playback" "$scratch/card.json"
swift run --package-path "$demo" -c release PlaybackBenchmark "$scratch/card.json" "$target/release/libsuperimg_rust.dylib" "${1:-5}"
