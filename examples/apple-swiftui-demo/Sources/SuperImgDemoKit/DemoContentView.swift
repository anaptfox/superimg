import SuperImg
import SwiftUI
#if os(macOS)
import AppKit
#endif

public struct DemoContentView: View {
    @State private var vm = DemoViewModel()

    private let accentPresets: [(name: String, hex: String, color: Color)] = [
        ("Sky", "#38bdf8", .cyan),
        ("Emerald", "#22c55e", .green),
        ("Amber", "#f59e0b", .orange),
        ("Rose", "#f43f5e", .pink),
        ("Violet", "#a78bfa", .purple),
    ]

    public init() {}

    public var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 18) {
                    canvasSection
                    transportSection
                    controlsSection
                    exportSection
                }
                .padding(20)
            }
            .navigationTitle("SuperImg Native Demo")
            .task { await vm.load() }
            .onDisappear { vm.stop() }
        }
    }

    @ViewBuilder
    private var canvasSection: some View {
        VStack(alignment: .leading, spacing: 8) {
            ZStack {
                RoundedRectangle(cornerRadius: 16)
                    .fill(Color.black.opacity(0.9))
                if let frame = vm.currentFrame {
                    SuperImgMetalSurface(
                        frame: frame,
                        assets: vm.artifact?.assets ?? [:],
                        videoProvider: vm.videoProvider,
                        useGPUCompositor: vm.useGPUCompositor,
                        onEntityTap: { match in
                            vm.handleEntityTap(match)
                        }
                    )
                    .clipShape(RoundedRectangle(cornerRadius: 16))
                } else {
                    ProgressView("Loading SuperImg Metal Canvas…")
                        .tint(.white)
                        .foregroundStyle(.white)
                }
            }
            .aspectRatio(16.0 / 9.0, contentMode: .fit)
            .shadow(color: .black.opacity(0.25), radius: 14, y: 6)

            HStack(spacing: 12) {
                Label("State: \(vm.activeState)", systemImage: "bolt.circle.fill")
                    .font(.caption.monospaced().bold())
                    .foregroundStyle(vm.activeState == "celebrate" ? .green : .cyan)
                Spacer()
                Text("Tapped: \(vm.lastTappedEntity)")
                    .font(.caption.monospaced())
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
                Text(String(format: "p95 %.2f ms", vm.sampleP95Ms))
                    .font(.caption.monospaced())
                    .foregroundStyle(.secondary)
            }
        }
    }

    private var transportSection: some View {
        HStack(spacing: 12) {
            Button {
                vm.togglePlay()
            } label: {
                Label(vm.isPlaying ? "Pause" : "Play", systemImage: vm.isPlaying ? "pause.fill" : "play.fill")
            }
            .buttonStyle(.borderedProminent)

            Slider(
                value: Binding(
                    get: { vm.currentSeconds },
                    set: { vm.scrub(to: $0) }
                ),
                in: 0...max(0.1, vm.durationSeconds)
            )

            Text(String(format: "%.2fs", vm.currentSeconds))
                .font(.caption.monospacedDigit())
                .frame(width: 48, alignment: .trailing)

            Button("Celebrate") {
                vm.triggerCelebrate()
            }
            .buttonStyle(.bordered)
        }
    }

    private var controlsSection: some View {
        GroupBox("Typed LaunchCardInputs (Swift Codegen)") {
            VStack(alignment: .leading, spacing: 14) {
                HStack {
                    Text("Headline")
                        .frame(width: 84, alignment: .leading)
                    TextField("Headline", text: $vm.inputs.headline)
                        .textFieldStyle(.roundedBorder)
                        .onChange(of: vm.inputs.headline) { vm.applyInputs() }
                }

                HStack {
                    Text("Subtitle")
                        .frame(width: 84, alignment: .leading)
                    TextField("Subtitle", text: $vm.inputs.subtitle)
                        .textFieldStyle(.roundedBorder)
                        .onChange(of: vm.inputs.subtitle) { vm.applyInputs() }
                }

                HStack {
                    Text("Theme")
                        .frame(width: 84, alignment: .leading)
                    Picker("Theme", selection: $vm.inputs.theme) {
                        ForEach(LaunchCardInputs.Theme.allCases, id: \.self) { theme in
                            Text(theme.rawValue.capitalized).tag(theme)
                        }
                    }
                    .pickerStyle(.segmented)
                    .onChange(of: vm.inputs.theme) { vm.applyInputs() }
                }

                HStack {
                    Text("Accent")
                        .frame(width: 84, alignment: .leading)
                    HStack(spacing: 10) {
                        ForEach(accentPresets, id: \.hex) { preset in
                            Button {
                                vm.inputs.accent = preset.hex
                                vm.applyInputs()
                            } label: {
                                Circle()
                                    .fill(preset.color)
                                    .frame(width: 24, height: 24)
                                    .overlay(
                                        Circle()
                                            .strokeBorder(.white, lineWidth: vm.inputs.accent == preset.hex ? 2.5 : 0)
                                    )
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel(preset.name)
                        }
                    }
                }

                HStack {
                    Text("Speed")
                        .frame(width: 84, alignment: .leading)
                    Slider(value: $vm.inputs.speed, in: 0.25...2.5)
                        .onChange(of: vm.inputs.speed) { vm.applyInputs() }
                    Text(String(format: "%.2fx", vm.inputs.speed))
                        .font(.caption.monospacedDigit())
                        .frame(width: 44, alignment: .trailing)
                }

                HStack(spacing: 20) {
                    Toggle("Embedded Video Slot", isOn: $vm.inputs.showVideo)
                        .onChange(of: vm.inputs.showVideo) { vm.applyInputs() }
                    Toggle("Audio Chime", isOn: $vm.soundEnabled)
                    Toggle("GPU Compositor", isOn: $vm.useGPUCompositor)
                }
            }
            .padding(.top, 6)
        }
    }

    private var exportSection: some View {
        GroupBox("On-Device H.264 + AAC Export (Zero FFmpeg)") {
            HStack(spacing: 12) {
                Button {
                    vm.exportMP4()
                } label: {
                    if vm.isExporting {
                        ProgressView()
                            .controlSize(.small)
                    } else {
                        Label("Export MP4 + AAC", systemImage: "square.and.arrow.up.fill")
                    }
                }
                .buttonStyle(.borderedProminent)
                .disabled(vm.isExporting || vm.artifact == nil)

                if let mp4URL = vm.exportedMP4URL {
                    ShareLink(item: mp4URL) {
                        Label("Share MP4", systemImage: "paperplane.fill")
                    }
                    .buttonStyle(.bordered)
                    #if os(macOS)
                    Button("Reveal in Finder") {
                        NSWorkspace.shared.activateFileViewerSelecting([mp4URL])
                    }
                    .buttonStyle(.bordered)
                    #endif
                }

                Spacer()
                Text(vm.statusMessage)
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .lineLimit(2)
            }
            .padding(.top, 4)
        }
    }
}
