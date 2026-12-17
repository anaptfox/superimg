#!/usr/bin/env bash
# Usage: bash examples/apple-swiftui-demo/scripts/benchmark-ios.sh target-udid output-directory [seconds] [--device]
# Defaults to an already booted arm64 iOS Simulator. Device runs require a
# matching iOS development profile and the SHA-1 of its signing certificate.
set -euo pipefail
target=${1:?Pass a target UDID}
sdk=iphonesimulator
triple=arm64-apple-ios18.0-simulator
rust_target=aarch64-apple-ios-sim
case ${4:-} in
    --device)
        sdk=iphoneos
        triple=arm64-apple-ios18.0
        rust_target=aarch64-apple-ios
        profile=$(realpath "${IOS_PROFILE:?Set IOS_PROFILE to a development mobileprovision}")
        : "${IOS_IDENTITY:?Set IOS_IDENTITY to a development certificate SHA-1}"
        ;;
    --matrix|"") ;;
    *) exit 2 ;;
esac
mkdir -p "${2:?Supply an evidence directory}"
out=$(cd "$2" && pwd)
seconds=${3:-60}
[[ "$seconds" =~ ^[1-9][0-9]*$ ]] || exit 2
cd "$(dirname "$0")/../../.."
demo=examples/apple-swiftui-demo
kit="$demo/Sources/SuperImgDemoKit"
swift=packages/superimg-swift/Sources/SuperImg
rust=packages/superimg-rust
tmp=$(mktemp -d)
app=$tmp/Sustained.app
mkdir "$app"
id=com.superimg.bench.sustained
simctl_cmd() {
    if [[ -n "${SIMCTL:-}" ]]; then
        "$SIMCTL" "$@"
    else
        xcrun simctl "$@"
    fi
}
devicectl_cmd() {
    if [[ -n "${DEVICECTL:-}" ]]; then
        "$DEVICECTL" "$@"
    else
        xcrun devicectl "$@"
    fi
}
cleanup() {
    [[ "$sdk" == iphonesimulator ]] && simctl_cmd terminate "$target" "$id" >/dev/null 2>&1 || true
    rm -rf "$tmp"
}
trap cleanup EXIT
node --input-type=module - "$demo/scene" "$app/card.json" "${4:-}" <<'JS'
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { compilePreparedScene } from "./packages/superimg-core/dist/bundler.js";
const [, , dir, target, mode] = process.argv;
const options = JSON.parse(readFileSync(dir + "/LaunchCard.options.json", "utf8"));
writeFileSync(target, JSON.stringify(await compilePreparedScene(dir + "/LaunchCard.media.ts", options)));
if (mode === "--matrix" || process.env.PLAY_HZ === "120" || process.env.BUILD_120 === "1") {
    // Preserve the author's original scene. Compile the same three seconds at
    // double temporal resolution rather than replaying the 60 fps samples twice.
    const source = readFileSync(dir + "/LaunchCard.media.ts", "utf8");
    if (!source.includes("fps: 60,")) throw Error("Expected 60 fps LaunchCard");
    const scratch = mkdtempSync(dir + "/.benchmark-");
    try {
        const path = scratch + "/LaunchCard.media.ts";
        writeFileSync(path, source.replace("fps: 60,", "fps: 120,"));
        const program = await compilePreparedScene(path, options);
        if (program.frames !== 360) throw Error("Expected 360 frames");
        writeFileSync(target.replace(/card.json$/, "card120.json"), JSON.stringify(program));
    } finally { rmSync(scratch, { recursive: true, force: true }); }
}
JS
cargo build --release --locked --manifest-path "$rust/Cargo.toml" --lib --target "$rust_target"
lib=${CARGO_TARGET_DIR:-"$PWD/$rust/target"}/$rust_target/release/libsuperimg_rust.a
flags=(-sdk "$(xcrun --sdk "$sdk" --show-sdk-path)" -target "$triple" -swift-version 6 -O -whole-module-optimization)
xcrun --sdk "$sdk" swiftc "${flags[@]}" -emit-library -static -emit-module \
    -emit-module-path "$tmp/SuperImg.swiftmodule" -module-name SuperImg "$swift"/*.swift -o "$tmp/libSuperImg.a"
for symbol in si_scene_new si_scene_error si_scene_sample si_scene_set_state si_scene_sample_frame si_scene_free; do
    flags+=(-Xlinker -u -Xlinker "_$symbol")
done
xcrun --sdk "$sdk" swiftc "${flags[@]}" -I "$tmp" -L "$tmp" -lSuperImg \
    "$demo/Benchmarks/Sustained.swift" "$kit/DemoViewModel.swift" "$kit/Generated/LaunchCardInputs.swift" \
    "$lib" -Xlinker -export_dynamic -o "$app/Sustained"
cat > "$app/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>$id</string>
<key>CFBundleName</key><string>Sustained</string>
<key>CFBundleExecutable</key><string>Sustained</string>
<key>CFBundleVersion</key><string>1</string>
<key>CFBundleShortVersionString</key><string>1.0</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>MinimumOSVersion</key><string>18.0</string>
<key>CADisableMinimumFrameDurationOnPhone</key><true/>
<key>UILaunchScreen</key><dict/>
<key>UIApplicationSceneManifest</key><dict><key>UIApplicationSupportsMultipleScenes</key><false/></dict>
</dict></plist>
PLIST
if [[ $sdk == iphoneos ]]; then
    cp "$profile" "$app/embedded.mobileprovision"
    security cms -D -i "$profile" > "$tmp/profile.plist"
    python3 - "$tmp" "$id" "$target" "$IOS_IDENTITY" <<'PY_SIGN'
import fnmatch, hashlib, plistlib, sys
tmp, bundle, device, identity = sys.argv[1:]
with open(tmp + "/profile.plist", "rb") as f:
    profile = plistlib.load(f)
ent = profile["Entitlements"]
identifier = profile["ApplicationIdentifierPrefix"][0] + "." + bundle
if (not fnmatch.fnmatchcase(identifier, ent["application-identifier"])
        or device not in profile["ProvisionedDevices"] or not ent.get("get-task-allow")
        or identity.lower() not in [hashlib.sha1(c).hexdigest() for c in profile["DeveloperCertificates"]]):
    sys.exit("Incompatible development profile, device, or certificate")
with open(tmp + "/entitlements.plist", "wb") as f:
    plistlib.dump({"application-identifier": identifier, "get-task-allow": True,
                   "com.apple.developer.team-identifier": profile["TeamIdentifier"][0]}, f)
PY_SIGN
    codesign --force --sign "$IOS_IDENTITY" --entitlements "$tmp/entitlements.plist" "$app"
else
    codesign --force --sign - "$app"
fi
shasum "$swift"/*.swift "$demo"/Benchmarks/* "$kit/DemoViewModel.swift" "$kit/Generated/LaunchCardInputs.swift" "$lib" "$app"/card*.json "$app/Sustained" > "$out/build.sha"
if [[ $sdk == iphoneos ]]; then
    devicectl_cmd device install app --device "$target" "$app" --timeout 90
    run_device_case() {
        local dest=$1 hz=$2 height=$3 mode=$4 pace=$5
        mkdir -p "$dest"
        local result="playback-$(uuidgen).json"
        echo "$result" > "$dest/result-name"
        DEVICECTL_CHILD_PLAY_SECONDS="$seconds" DEVICECTL_CHILD_PLAY_RESULT="$result" \
        DEVICECTL_CHILD_PLAY_HZ="$hz" DEVICECTL_CHILD_PLAY_HEIGHT="$height" \
        DEVICECTL_CHILD_PLAY_MODE="$mode" DEVICECTL_CHILD_PLAY_PACING="$pace" \
            devicectl_cmd device process launch --device "$target" --terminate-existing "$id"
        sleep "$((seconds + 4))"
        for ((i=0; i<20; i++)); do
            if devicectl_cmd device copy from --device "$target" --domain-type appDataContainer \
                --domain-identifier "$id" --source "Documents/$result" --destination "$dest/$result" --timeout 15; then
                mv "$dest/$result" "$dest/playback.json"
                python3 "$demo/Benchmarks/report.py" "$dest/playback.json" | tee "$dest/summary.json"
                return 0
            fi
            sleep 2
        done
        echo "Could not retrieve $result" >&2
        return 1
    }
    if [[ "${DEVICE_CASES:-}" == "1080-promotion" ]]; then
        run_device_case "$out/display-1080-60" 60 1080 display paced
        run_device_case "$out/display-1080-120" 120 1080 display paced
    else
        run_device_case "$out" "${PLAY_HZ:-60}" "${PLAY_HEIGHT:-540}" "${PLAY_MODE:-display}" "${PLAY_PACING:-paced}"
    fi
    exit 0
fi
simctl_cmd install "$target" "$app"
container=$(simctl_cmd get_app_container "$target" "$id" data)
run_simulator() {
    local dest=$1 hz=$2 height=$3 mode=$4 pace=$5 stall=${6:-0}
    local result=$container/Documents/playback.json
    mkdir -p "$dest"
    rm -f "$result"
    simctl_cmd terminate "$target" "$id" >/dev/null 2>&1 || true
    SIMCTL_CHILD_PLAY_SECONDS="$seconds" SIMCTL_CHILD_PLAY_HZ="$hz" \
    SIMCTL_CHILD_PLAY_HEIGHT="$height" SIMCTL_CHILD_PLAY_MODE="$mode" SIMCTL_CHILD_PLAY_PACING="$pace" \
    SIMCTL_CHILD_PLAY_MAIN_STALL_MS="$stall" \
        simctl_cmd launch --stdout="$dest/stdout.log" --stderr="$dest/stderr.log" "$target" "$id" >/dev/null
    for ((i=0; i<seconds+40; i++)); do
        if [[ -f "$result" ]]; then
            cp "$result" "$dest/playback.json"
            python3 "$demo/Benchmarks/report.py" "$dest/playback.json" | tee "$dest/summary.json"
            return
        fi
        sleep 1
    done
    echo "No result, see $dest/stderr.log" >&2
    return 1
}
if [[ ${4:-} == --matrix ]]; then
    run_simulator "$out/baseline" 60 540 display legacy
    for height in 540 1080; do
        run_simulator "$out/display-$height-60" 60 "$height" display paced
        run_simulator "$out/display-$height-120" 120 "$height" display paced
        run_simulator "$out/stress-$height-120" 120 "$height" stress paced
    done
else
    run_simulator "$out" 60 540 display paced
fi
