# SuperImg Justfile

# Root directory of the monorepo (where this Justfile lives)
root := justfile_directory()

# Default recipe lists available commands
default:
    @just --list

# === Setup ===

# First-time setup: install deps + rebuild all packages (clean + build)
[group('setup')]
setup: install rebuild
    @echo "✓ Setup complete! You're ready to go."

# Install all dependencies
[group('setup')]
install:
    pnpm install

# Prune the local Turbo cache (frees disk space)
[group('setup')]
cache-clean:
    rm -rf .turbo/cache

# === Development ===

# Start all packages in dev/watch mode
[group('dev')]
dev:
    pnpm run dev

# Generate playground examples from examples/<category>/
[group('dev')]
generate-examples:
    npx tsx scripts/generate-examples.ts

# Scaffold a Scene Studio artwork under apps/scene-studio/src/artworks/<name>/
[group('dev')]
new-artwork name:
    npx tsx scripts/new-artwork.ts {{name}}

# Start the docs site (port 3001) after building/generating its dependencies
[group('dev')]
docs:
    pnpm turbo:prepare && npx turbo run generate ^build --filter=docs
    pnpm --filter docs run dev

# Run an example by name
[group('dev')]
example name:
    cd "{{root}}/examples/{{name}}" && pnpm run dev

# Build a specific package
[group('dev')]
build-pkg name:
    pnpm --filter "*{{name}}*" run build

# Dev/watch a specific package
[group('dev')]
dev-pkg name:
    pnpm --filter "*{{name}}*" run dev

# Test a specific package (name = directory under packages/, e.g. superimg-core)
[group('dev')]
test-pkg name:
    cd "{{root}}/packages/{{name}}" && pnpm run test

# === Media stack (CLI / check / inspect / export) ===
# Dependency order (turbo --filter=@foxworth/superimg-cli... walks deps):
#   types → stdlib → core → encode → node → cli
#   (+ superimg umbrella when assembling public bin)
#
# Agents: after editing ANY of those packages, run `just build-render` before
# `node packages/superimg-cli/dist/cli.js …`. Do NOT build only one package —
# stale dist is the usual "my flag/encoder change did nothing" failure.

# Build render stack in dependency order (turbo filter)
[group('media')]
build-render:
    pnpm run build:render

# Build the @foxworth/superimg linked-consumer surface (define, player, node, edge, browser + v2 receipt)
[group('media')]
build-linked:
    pnpm run build:linked

# Clean + rebuild render stack only
[group('media')]
rebuild-render:
    pnpm run rebuild:render

# Inspect an already-mounted live browser (does not build, launch, or reload).
[group('media')]
browser-inspect *args:
    node --import tsx scripts/browser-inspection/cli.ts {{args}}

# Run the shared value-runtime contract in Node and workerd.
[group('media')]
test-runtime: build-render
    pnpm --filter @superimg/core test -- runtime/runtime.test.ts
    pnpm --filter @superimg/runtime-conformance test
    pnpm --filter @superimg/runtime-conformance test:edge-resolution
    pnpm --filter @superimg/runtime-conformance test:edge

# Run the opt-in WebKit conformance and indexed pixel replay suites.
[group('media')]
test-runtime-web: build-render
    pnpm --filter @superimg/runtime-conformance test:browser

# Run Boundary-native project interaction and publication proofs.
[group('media')]
test-interactions: build-render
    pnpm --filter @superimg/interactions test

# Replay identical indexed frames on Apple and through PNG/MP4 export.
[group('media')]
test-pixels: build-render
    node --test packages/superimg-runtime-conformance/pixel-replay/studies.test.js
    pnpm --filter @superimg/runtime-conformance test:native-pixels
    node packages/superimg-runtime-conformance/pixel-replay/build.mjs

# Assemble the procedural gallery, verify the original frames and decode all three MP4s on macOS.
[group('media')]
test-pixel-studies: build-render
    node --test packages/superimg-runtime-conformance/pixel-replay/studies.test.js
    node packages/superimg-runtime-conformance/pixel-replay/build.mjs
    node packages/superimg-runtime-conformance/pixel-replay/prepare-studies.mjs
    swift run -c release --package-path packages/superimg-runtime-conformance/native-pixels NativePixels --studies "${SUPERIMG_PIXEL_OUTPUT:-packages/superimg-runtime-conformance/dist/studies}"

# Build the optional Rust prepared-scene runtime (libsuperimg_rust.dylib / .a)
[group('media')]
build-rust:
    cargo build --locked --release --manifest-path packages/superimg-rust/Cargo.toml

# Verify prepared scenes across TypeScript, Rust, CLI bundles, Swift FFI, and Metal GPU compositor
[group('media')]
test-prepared: build-render build-rust
    #!/usr/bin/env bash
    set -euo pipefail
    cargo test --locked --manifest-path "{{root}}/packages/superimg-rust/Cargo.toml"
    TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/superimg-prepared-gate.XXXXXX")"
    trap 'rm -rf "$TMP_DIR"' EXIT
    node "{{root}}/packages/superimg-rust/tests/parity.mjs" "$TMP_DIR"
    node "{{root}}/packages/superimg-cli/dist/cli.js" compile \
      "{{root}}/examples/apple-swiftui-demo/scene/LaunchCard.media.ts" \
      --target native \
      --prepared-options "{{root}}/examples/apple-swiftui-demo/scene/LaunchCard.options.json" \
      -o "$TMP_DIR/LaunchCard.superimg" \
      --json >/dev/null
    LIB="{{root}}/packages/superimg-rust/target/release/libsuperimg_rust.dylib"
    if [ ! -f "$LIB" ] && [ -f "{{root}}/packages/superimg-rust/target/release/libsuperimg_rust.so" ]; then
      LIB="{{root}}/packages/superimg-rust/target/release/libsuperimg_rust.so"
    fi
    if command -v swift >/dev/null 2>&1; then
      SUPERIMG_RUST_PARITY="$TMP_DIR" \
      SUPERIMG_RUST_CARD="$TMP_DIR/card.json" \
      SUPERIMG_RUST_BUNDLE="$TMP_DIR/LaunchCard.superimg" \
      SUPERIMG_RUST_LIBRARY="$LIB" \
      swift test --package-path "{{root}}/packages/superimg-swift" \
        --filter "PreparedSceneTests|GPURendererTests|BorrowedDisplayListTests"
    fi
    JAVA_HOME_RESOLVED="${JAVA_HOME:-$(/usr/libexec/java_home 2>/dev/null || true)}"
    if [ -n "$JAVA_HOME_RESOLVED" ] && command -v gradle >/dev/null 2>&1; then
      (
        export JAVA_HOME="$JAVA_HOME_RESOLVED"
        cd "{{root}}/packages/superimg-kotlin"
        ./build-prepared.sh jvm
        gradle jvmTest -PpreparedFixture="$TMP_DIR/card.json" -PpreparedBundle="$TMP_DIR/LaunchCard.superimg"
      )
    fi

# Run Node (resvg) <-> Apple (CoreGraphics + Metal + Zero-JS + Swift codegen) pixel-parity E2E
[group('media')]
test-native-e2e:
    pnpm --filter @superimg/runtime-conformance test:native-pixels
    pnpm --filter @superimg/runtime-conformance test:native-pulse
    cd "{{root}}/packages/superimg-swift" && swift test
    node "{{root}}/scripts/run-apple-parity-e2e.mjs"

# Run full SuperImg Swift test suite live on the booted iOS Simulator (or first available iPhone simulator)
[group('media')]
test-ios-sim:
    #!/usr/bin/env bash
    set -euo pipefail
    SIM_ID=$(xcrun simctl list devices booted -j | node -e 'const d=JSON.parse(require("fs").readFileSync(0,"utf8")).devices; for(const list of Object.values(d)){const m=list.find(x=>x.state==="Booted" && /iPhone/.test(x.name)); if(m){console.log(m.udid); process.exit(0);}}' || true)
    if [ -z "$SIM_ID" ]; then
      SIM_ID=$(xcrun simctl list devices available -j | node -e 'const d=JSON.parse(require("fs").readFileSync(0,"utf8")).devices; for(const list of Object.values(d)){const m=list.find(x=>/iPhone/.test(x.name)); if(m){console.log(m.udid); process.exit(0);}}')
    fi
    echo "Running SuperImg Swift tests on iOS Simulator $SIM_ID..."
    cd "{{root}}/packages/superimg-swift"
    xcodebuild test -scheme SuperImg-Package -destination "platform=iOS Simulator,id=$SIM_ID" -skip-testing:SuperImgTests/CrossOSEndToEndTests

# Build & test the multiplatform SwiftUI demo app (macOS + booted iOS Simulator)
[group('media')]
test-apple-demo:
    #!/usr/bin/env bash
    set -euo pipefail
    cd "{{root}}/examples/apple-swiftui-demo"
    swift build --product SuperImgDemoApp
    swift test
    SIM_ID=$(xcrun simctl list devices booted -j | node -e 'const d=JSON.parse(require("fs").readFileSync(0,"utf8")).devices; for(const list of Object.values(d)){const m=list.find(x=>x.state==="Booted" && /iPhone/.test(x.name)); if(m){console.log(m.udid); process.exit(0);}}' || true)
    if [ -n "$SIM_ID" ]; then
      echo "Running SuperImgDemoTests on iOS Simulator $SIM_ID..."
      xcodebuild test -scheme SuperImgDemoApp-Package -destination "platform=iOS Simulator,id=$SIM_ID"
    fi

# Fetch, build, and pack required private/sibling repos (`vendor.lock.json`) into gitignored `vendor/`
[group('media')]
vendor *args:
    node scripts/vendor-sync.mjs {{args}}

# Refresh `vendor.lock.json` to latest upstream `main` and re-pack into gitignored `vendor/`
[group('media')]
vendor-update *args:
    node scripts/vendor-sync.mjs --update {{args}}

# Pull, pack, and refresh `@foxworth/boundary` directly from GitHub (`anaptfox/boundary`).
[group('media')]
vendor-boundary ref="main" repo="anaptfox/boundary":
    node scripts/vendor-sync.mjs --package @foxworth/boundary --ref "{{ref}}" --repo "{{repo}}"

# Pull, pack, and refresh `@foxworth/sigil` directly from GitHub (`anaptfox/sigil`); needs repo read access.
[group('media')]
vendor-sigil ref="main" repo="anaptfox/sigil":
    node scripts/vendor-sync.mjs --package @foxworth/sigil --ref "{{ref}}" --repo "{{repo}}"

# Ensure render stack is built, then print the monorepo CLI path
[group('media')]
cli-path: build-render
    @echo "{{root}}/packages/superimg-cli/dist/cli.js"

# Build render stack, then run the monorepo CLI
[group('media')]
cli *args: build-render
    node packages/superimg-cli/dist/cli.js {{args}}

# Run the already-built monorepo CLI without rebuilding (fast repeated calls)
[group('media')]
cli-now *args:
    node packages/superimg-cli/dist/cli.js {{args}}

# Validate a retained composition end to end: focused schedule/player tests,
# compiled inspection, and one encoded export. Example is a canonical .media.ts path.
[group('media')]
verify-composition example destination="youtube": build-render
    pnpm --filter @superimg/player build
    pnpm --filter @superimg/core test -- composition/plan.test.ts
    pnpm --filter @superimg/player test -- src/dom-player.test.ts
    pnpm --filter @foxworth/superimg-cli test -- composition.e2e.test.ts
    pnpm --filter @superimg/integration-tests test -- composition-host.e2e.test.ts
    node packages/superimg-cli/dist/cli.js check "{{example}}"
    node packages/superimg-cli/dist/cli.js inspect "{{example}}" --pretty
    node packages/superimg-cli/dist/cli.js export "{{example}}" --for "{{destination}}"

# Compile a short clip to a seekable plate atlas
[group('media')]
plate *args: build-render
    node packages/superimg-cli/dist/cli.js plate {{args}}

# === Quality ===

# L1 fast affected check (for inner-loop dev & agents)
[group('quality')]
quick:
    pnpm run check:affected

# L2 full authoritative Turbo quality graph + boundary/codec verification
[group('quality')]
check:
    pnpm run check

# Build all packages
[group('quality')]
build:
    pnpm run build

# Build only affected packages
[group('quality')]
build-affected:
    pnpm run build:affected

# Clean all dist/ artifacts and rebuild everything from scratch
[group('quality')]
rebuild:
    pnpm run rebuild

# Run all tests
[group('quality')]
test:
    pnpm run test

# Run tests only for affected packages
[group('quality')]
test-affected:
    pnpm run test:affected

# Run all tests with coverage
[group('quality')]
test-coverage:
    pnpm run test:coverage

# Lint all packages
[group('quality')]
lint:
    pnpm run lint

# Type-check every workspace that declares a type-check task
[group('quality')]
typecheck:
    pnpm run typecheck

# Clean all build artifacts
[group('quality')]
clean:
    pnpm run clean

# Verify browser virtual modules are built from current sources
[group('quality')]
verify-browser-virtuals:
    cd "{{root}}/packages/superimg-core" && pnpm run verify:generated

# === Release ===
# Publishing is manual-only: run these from a maintainer machine.
# CI never publishes to npm — GitHub Actions are for testing/rendering only.

# Interactive version bump for the public package
[group('release')]
bump:
    #!/usr/bin/env bash
    set -euo pipefail
    ROOT="{{root}}"
    BUMP_TYPE=$(gum choose --header "Bump type?" "patch" "minor" "major")
    echo ""
    just versions
    echo ""
    if gum confirm "Bump all 4 public packages ($BUMP_TYPE)?"; then
        cd "$ROOT/packages/superimg" && pnpm version "$BUMP_TYPE" --no-git-tag-version
        NEW_VERSION=$(cd "$ROOT/packages/superimg" && node -p 'require("./package.json").version')
        cd "$ROOT/packages/superimg-cli" && pnpm version "$NEW_VERSION" --no-git-tag-version
        cd "$ROOT/packages/superimg-node-public" && pnpm version "$NEW_VERSION" --no-git-tag-version
        cd "$ROOT/packages/superimg-interactions-public" && pnpm version "$NEW_VERSION" --no-git-tag-version
        echo ""
        gum style --foreground 212 "✓ All 4 public packages bumped to v$NEW_VERSION!"
        echo ""
        just versions
        echo ""
        cd "$ROOT" && git add \
            packages/superimg/package.json \
            packages/superimg-cli/package.json \
            packages/superimg-node-public/package.json \
            packages/superimg-interactions-public/package.json
        cd "$ROOT" && git commit -m "chore: bump to v$NEW_VERSION"
        cd "$ROOT" && git tag -a "v$NEW_VERSION" -m "Release v$NEW_VERSION"
        gum style --foreground 212 "✓ Committed and tagged v$NEW_VERSION"
    else
        gum style --foreground 196 "Cancelled"
        exit 1
    fi

# Publish the public package to npm (manual-only; runs full check first)
[group('release')]
publish:
    #!/usr/bin/env bash
    set -euo pipefail
    ROOT="{{root}}"

    # Fail fast on auth before anything expensive.
    # npm login sessions last only 2 hours (since Dec 2025).
    if ! npm whoami >/dev/null 2>&1; then
        gum style --foreground 196 "✗ Not authenticated to npm"
        gum style --foreground 99 "Run 'npm login' (sessions expire after 2 hours), then re-run just publish"
        exit 1
    fi
    gum style --foreground 212 "✓ Authenticated as $(npm whoami)"
    echo ""

    # Full check so a standalone `just publish` can never ship a stale dist/
    just check
    echo ""

    just versions
    echo ""
    if gum confirm "Publish superimg to npm?"; then
        echo "Publishing superimg..."
        cd "$ROOT/packages/superimg" && pnpm publish
        echo ""
        gum style --foreground 212 --bold "✓ superimg published!"
    else
        gum style --foreground 196 "Cancelled"
        exit 1
    fi

# Dry-run publish across all 4 public packages to see what would be published
[group('release')]
publish-dry: versions
    #!/usr/bin/env bash
    set -euo pipefail
    CACHE_DIR="$(mktemp -d "${TMPDIR:-/tmp}/superimg-publish-dry.XXXXXX")"
    trap 'rm -rf "$CACHE_DIR"' EXIT
    for dir in packages/superimg packages/superimg-cli packages/superimg-node-public packages/superimg-interactions-public; do
        echo "=== $dir ==="
        (cd "{{root}}/$dir" && NPM_CONFIG_CACHE="$CACHE_DIR" pnpm publish --dry-run --no-git-checks)
    done

# Pack release .tgz tarballs + SHA-256 manifest for all 4 public packages into dist-release/
[group('release')]
pack-release: versions
    #!/usr/bin/env bash
    set -euo pipefail
    OUT="{{root}}/dist-release"
    rm -rf "$OUT"
    mkdir -p "$OUT"
    for dir in packages/superimg packages/superimg-cli packages/superimg-node-public packages/superimg-interactions-public; do
        (cd "{{root}}/$dir" && pnpm pack --pack-destination "$OUT")
    done
    (cd "$OUT" && shasum -a 256 *.tgz > SHA256SUMS.txt && cat SHA256SUMS.txt)

# Verify packed @foxworth/superimg tarball in an isolated strict TypeScript + Node consumer
[group('release')]
check-canary: pack-release
    node scripts/check-canary.mjs

# Verify library contracts and surface guards without assigning model scores.
[group('quality')]
check-kernel-contracts: build-render
    node scripts/check-kernel-contracts.mjs

# Full release: optionally bump -> publish (publish runs the full check)
[group('release')]
release:
    #!/usr/bin/env bash
    set -euo pipefail

    gum style --border double --align center --width 50 --margin "1" \
        "$(gum style --foreground 212 --bold '🚀 Release Workflow')"
    echo ""

    just versions
    echo ""

    if gum confirm "Bump versions?" --default=false; then
        just bump
        echo ""
    else
        gum style --foreground 99 "Skipping version bump (using existing versions)"
        echo ""
    fi

    just publish

# === Skills ===

# Install the SuperImg skill via the CLI (after building packages/superimg).
# For end users: `superimg skill install` — see packages/superimg-cli/src/cli/commands/skill/.
[group('skills')]
skill-dev:
    cd "{{root}}/packages/superimg" && pnpm exec superimg skill install --all-hosts

# Regenerate all agent plugin adapters (Grok Build, Grok Bot, Codex)
[group('skills')]
agent-plugins:
    pnpm --filter @superimg/agent-plugins run build

# === Blitz wasm rasterizer (HTML surfaces) ===

# Build @superimg/blitz wasm (crates.io Blitz, no NAPI)
[group('blitz')]
blitz-wasm:
    cd "{{root}}/packages/superimg-blitz" && pnpm run build:wasm

# Rasterize a sample HTML frame via Blitz wasm (writes packages/superimg-blitz/output/*.png)
[group('blitz')]
blitz-spike: blitz-wasm
    cd "{{root}}/packages/superimg-blitz" && pnpm run spike

# === Info ===

# Show current package versions across all 4 public packages
[group('info')]
versions:
    #!/usr/bin/env bash
    set -euo pipefail
    SUPERIMG_VER=$(node -p 'require("./packages/superimg/package.json").version')
    CLI_VER=$(node -p 'require("./packages/superimg-cli/package.json").version')
    NODE_VER=$(node -p 'require("./packages/superimg-node-public/package.json").version')
    INT_VER=$(node -p 'require("./packages/superimg-interactions-public/package.json").version')
    if command -v gum >/dev/null 2>&1; then
        gum style --border rounded --padding "1 2" --margin "0" --width 52 \
            "$(gum style --foreground 212 --bold '@foxworth/superimg:')              v$SUPERIMG_VER" \
            "$(gum style --foreground 212 --bold '@foxworth/superimg-cli:')          v$CLI_VER" \
            "$(gum style --foreground 212 --bold '@foxworth/superimg-node:')         v$NODE_VER" \
            "$(gum style --foreground 212 --bold '@foxworth/superimg-interactions:') v$INT_VER"
    else
        echo "@foxworth/superimg:              v$SUPERIMG_VER"
        echo "@foxworth/superimg-cli:          v$CLI_VER"
        echo "@foxworth/superimg-node:         v$NODE_VER"
        echo "@foxworth/superimg-interactions: v$INT_VER"
    fi

# Check npm authentication
[group('info')]
check-auth:
    @npm whoami && echo "✓ Authenticated" || (echo "✗ Not authenticated" && exit 1)
