#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
DEMO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
REPO_ROOT="$(cd "$DEMO_DIR/../.." && pwd)"

node "$REPO_ROOT/packages/superimg-cli/dist/cli.js" build \
  "$DEMO_DIR/scene/LaunchCard.media.ts" \
  --target native \
  --prepared-options "$DEMO_DIR/scene/LaunchCard.options.json" \
  --swift-out "$DEMO_DIR/Sources/SuperImgDemoKit/Generated" \
  -o "$DEMO_DIR/Sources/SuperImgDemoKit/Resources/LaunchCard.superimg" \
  --json

echo "Built LaunchCard.superimg (with prepared.json) and LaunchCardInputs.swift"
