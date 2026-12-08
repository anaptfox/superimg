# SuperImg Apple SwiftUI Demo (iOS 18+ & macOS 14+)

A real multiplatform SwiftUI app showcasing one authored SuperImg scene ([`scene/LaunchCard.media.ts`](./scene/LaunchCard.media.ts)) running natively on Apple:

- **120 Hz Metal GPU Canvas** (`SuperImgMetalSurface`) with static-prefix subtree caching
- **Typed Swift Inputs Codegen** (`LaunchCardInputs.swift` generated directly by `superimg build --target native --swift-out`)
- **Interactive Tap Hit-Testing & State Machine** (tap the CTA card to transition `idle` ↔ `celebrate`)
- **Native Video Texture Compositing** (`SuperImgVideoFrameProvider` compositing real H.264 frames inside the `.video` slot)
- **Live Audio & On-Device H.264 + 48 kHz AAC MP4 Export** (`SuperImgAudioEngine` + `SuperImgExporter` with zero FFmpeg)

## Quick Start

### 1. Recompile the scene & regenerate Swift bindings (optional — prebuilt in repo)
```bash
bash examples/apple-swiftui-demo/scripts/build-demo.sh
```

### 2. Run on macOS
```bash
cd examples/apple-swiftui-demo
swift run SuperImgDemoApp
```

### 3. Run automated end-to-end tests (macOS & iOS Simulator)
```bash
# macOS
cd examples/apple-swiftui-demo && swift test

# Booted iOS Simulator (from repo root)
just test-apple-demo
```

Or open `examples/apple-swiftui-demo/Package.swift` directly in Xcode and pick any iOS Simulator or Mac destination.
