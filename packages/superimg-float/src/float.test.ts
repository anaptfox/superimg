import { describe, expect, it } from "vitest";
import { MAX_FLOAT_SURFACES } from "./index.js";
import { createFakeFloatDesktop } from "./testing.js";

describe("@foxworth/superimg-float", () => {
  it("enforces <= 2 surfaces (stage + composite hud), docks cleanly, and moves to a free display on full-screen", async () => {
    const desktop = createFakeFloatDesktop({
      displays: [
        { uuid: "main", primary: true, workArea: { x: 0, y: 25, width: 1440, height: 875 }, fullScreen: false, scale: 2 },
        { uuid: "ext", primary: false, workArea: { x: 1440, y: 0, width: 1920, height: 1080 }, fullScreen: false, scale: 2 },
      ],
    });

    const initial = desktop.renderLayout();
    expect(initial.length).toBeLessThanOrEqual(MAX_FLOAT_SURFACES);
    expect(initial.map((s) => s.key)).toEqual(["stage", "hud"]);
    expect(desktop.snapshot("stage")?.displayUuid).toBe("main");
    // HUD flips above stage when docked at bottom-right and bottom overflows workArea
    expect(desktop.snapshot("hud")?.steps).toContain("flip-to-fit:top");

    // Full-screen on main moves float to the free external display (unless aboveFullScreen=true)
    desktop.setDisplays([
      { uuid: "main", primary: true, workArea: { x: 0, y: 25, width: 1440, height: 875 }, fullScreen: true, scale: 2 },
      { uuid: "ext", primary: false, workArea: { x: 1440, y: 0, width: 1920, height: 1080 }, fullScreen: false, scale: 2 },
    ]);
    expect(desktop.snapshot("stage")?.displayUuid).toBe("ext");
    expect(desktop.snapshot("stage")?.visible).toBe(true);

    // Hiding HUD collapses to 1 surface
    await desktop.bridge.setHudVisible(false);
    const stageOnly = desktop.renderLayout();
    expect(stageOnly.map((s) => s.key)).toEqual(["stage"]);
  });

  it("retains lastAcceptedHash across compile errors, supports CAS wait, and captures sequential thumbnails without cold reloads", async () => {
    const desktop = createFakeFloatDesktop();
    const outline = [
      { id: "hook", label: "Hook", startSeconds: 0, endSeconds: 1.5 },
      { id: "demo", label: "Demo", startSeconds: 1.5, endSeconds: 4.0 },
      { id: "outro", label: "Outro", startSeconds: 4.0, endSeconds: 5.5 },
    ];

    const compiled = await desktop.controller.applyCompileUpdate({
      entry: "launch.media.ts",
      hash: "sha256:good-frame-1",
      outline,
    });
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) throw new Error("expected ok");

    // Compile error preserves lastAcceptedHash!
    await desktop.controller.applyCompileError("SyntaxError on line 42");
    expect(desktop.bridge.state().state.lastAcceptedHash).toBe("sha256:good-frame-1");
    expect(desktop.bridge.state().state.lastError).toBe("SyntaxError on line 42");

    // CAS surface wait resolves when bridge navigates
    const beforeRev = desktop.bridge.state().revision;
    const waiting = desktop.controller.wait({ afterRevision: beforeRev, timeoutMs: 2000 });
    await desktop.bridge.go("demo");
    const waited = await waiting;
    expect(waited.ok).toBe(true);
    if (waited.ok) {
      expect(waited.value.state.partId).toBe("demo");
      expect(waited.value.state.seconds).toBe(1.5);
    }

    // Stale CAS expectedRevision is rejected
    const stale = await desktop.controller.seek(2.5, beforeRev);
    expect(stale.ok).toBe(false);

    // Fast sequential thumbnail strip seeks each part on the already-loaded stage & restores playhead
    const thumbs = await desktop.controller.captureThumbnails();
    expect(thumbs).toHaveLength(3);
    expect(thumbs.map((t) => t.partId)).toEqual(["hook", "demo", "outro"]);
    expect(desktop.captureLog).toEqual([1, 2, 3]);
    // Last seek restores the user's parked playhead (`demo` @ 1.5s)
    expect(desktop.seekLog[desktop.seekLog.length - 1]).toEqual({ partId: "demo", seconds: 1.5 });
  });
});
