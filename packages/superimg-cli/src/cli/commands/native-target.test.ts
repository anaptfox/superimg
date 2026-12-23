import { readMediaArtifact } from "@superimg/core/ir-node";
import { evaluateNativeTimeline } from "@superimg/core/runtime";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { exportCommand } from "./export.js";
import { checkCommand, runCheck } from "./check.js";
import { compileCommand, runCompile } from "./compile.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "../../../../..");
const HELLO_WORLD_PATH = join(REPO_ROOT, "examples/basics/hello-world/hello-world.media.ts");

const originalCwd = process.cwd();
const roots: string[] = [];

afterEach(async () => {
  process.chdir(originalCwd);
  process.exitCode = undefined;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function createTemplate(name: string, contents: string): Promise<{ root: string; path: string }> {
  const root = await mkdtemp(join(tmpdir(), "superimg-native-target-"));
  roots.push(root);
  process.chdir(root);
  await writeFile(join(root, "package.json"), '{"type":"module"}\n');
  const path = join(root, `${name}.media.ts`);
  await writeFile(path, contents);
  return { root, path };
}

describe("--target native check and compile", { concurrent: false }, () => {
  it("rejects unsupported Image props during evaluation, including on the web", async () => {
    const { path } = await createTemplate("ignored-rotation", `
      import { image, Image } from "@foxworth/superimg";
      export default image({ render: () => Image({
        id: "hand", src: "hand.png", rotate: 35, origin: "bottom left",
      }) });
    `);
    for (const target of ["web", "native"] as const) {
      await expect(runCheck(path, { target })).rejects.toThrow(/Image.*hand.*rotate.*Vector.*vector\.group/);
    }
  });

  it("checks the export renderer between samples and preserves the web target", async () => {
    const { path } = await createTemplate("wave", `
      import { video, Frame, Image } from "@foxworth/superimg";
      export default video({ size: { width: 128, height: 128 }, duration: "12f", fps: 12,
        render: ctx => Frame({ width: 128, height: 128 }, Image({
          id: "hand", width: 48, height: 24, src: "hand.png",
          ...(ctx.time.frame === 3 || ctx.time.frame === 4 ? { style: { transform: "rotate(35deg)" } } : {}),
        })),
      });
    `);
    for (const options of [{}, { rasterizer: "blitz" }, { target: "native" }] as const) {
      const report = await runCheck(path, { at: "f:0,f:11", ...options });
      expect(report.ok).toBe(false);
      expect(report.issues.filter(issue => issue.code === "NATIVE_UNPORTABLE")).toEqual([
        expect.objectContaining({
          severity: "error", frame: 3, nodeId: "hand",
          details: { target: "native", reason: "style:transform" },
          suggestion: expect.stringMatching(/Vector.*vector\.group.*vector\.image/),
        }),
      ]);
    }
    const web = await runCheck(path, { target: "web" });
    expect(web.issues.some(issue => issue.code === "NATIVE_UNPORTABLE")).toBe(false);
  });

  it("keeps transform guidance on direct native and Blitz exports", async () => {
    const { path } = await createTemplate("unsupported-css", `
      import { image, Fill } from "@foxworth/superimg";
      export default image({ size: { width: 128, height: 128 },
        render: () => Fill({ id: "hand", color: "#ffe000", width: 48, height: 24, style: { transform: "rotate(35deg)" } }),
      });
    `);
    for (const rasterizer of ["native", "blitz"] as const) {
      await expect(exportCommand(path, { for: ["128x128.png"], rasterizer })).rejects.toMatchObject({
        code: "UNSUPPORTED_NATIVE_PAINT",
        suggestion: expect.stringMatching(/Vector.*vector\.group/),
        details: expect.objectContaining({ reason: "style:transform" }),
      });
    }
  });

  it("passes native portability check and compile for hello-world.media.ts", async () => {
    const outRoot = await mkdtemp(join(tmpdir(), "superimg-native-compile-ok-"));
    roots.push(outRoot);
    const outDir = join(outRoot, "hello-world.superimg");

    const checkReport = await runCheck(HELLO_WORLD_PATH, { target: "native" });
    expect(checkReport.ok).toBe(true);
    expect(checkReport.issues.some((issue) => issue.code === "NATIVE_UNPORTABLE")).toBe(false);

    const compileReport = await runCompile(HELLO_WORLD_PATH, {
      target: "native",
      output: outDir,
      json: true,
    });
    expect(compileReport.ok).toBe(true);
    expect(compileReport.target).toBe("native");
    expect(compileReport.nativePortable).toBe(true);
    expect(existsSync(join(outDir, "media.json"))).toBe(true);

    const mediaIr = JSON.parse(await readFile(join(outDir, "media.json"), "utf8")) as {
      extensions?: Record<string, { schemaVersion?: number; payload?: unknown }>;
    };
    expect(mediaIr.extensions?.["superimg.native"]).toEqual({
      schemaVersion: 0,
      payload: { portable: true, reasons: [] },
    });
  }, 30_000);

  it("fails --target native check and compile when a template uses Html()", async () => {
    const { root, path } = await createTemplate("html-box", `
      import { video, Frame, Fill, Html } from "@foxworth/superimg";
      export default video({
        duration: "0.2s",
        fps: 10,
        size: { width: 320, height: 180 },
        render() {
          return Frame(
            { id: "stage", width: "fill", height: "fill" },
            Fill({ id: "bg", color: "#111827" }),
            Html({ id: "embed-box", width: 200, height: 80, html: "<p>Web only</p>" }),
          );
        },
      });
    `);

    const webReport = await runCheck(path, { target: "web" });
    expect(webReport.issues.some((issue) => issue.code === "NATIVE_UNPORTABLE")).toBe(false);

    vi.stubEnv("SUPERIMG_RENDERER", undefined);
    const implicit = await runCheck(path);
    expect(implicit.issues.some(issue => issue.code === "NATIVE_UNPORTABLE")).toBe(true);
    const blitz = await runCheck(path, { rasterizer: "blitz" });
    expect(blitz.issues.some(issue => issue.code === "NATIVE_UNPORTABLE")).toBe(false);

    vi.stubEnv("SUPERIMG_RENDERER", "blitz");
    const fromEnv = await runCheck(path);
    expect(fromEnv.issues.some(issue => issue.code === "NATIVE_UNPORTABLE")).toBe(false);
    const nativeReport = await runCheck(path, { target: "native" });
    expect(nativeReport.ok).toBe(false);
    expect(nativeReport.issues).toContainEqual(
      expect.objectContaining({
        severity: "error",
        code: "NATIVE_UNPORTABLE",
        nodeId: "embed-box",
        frame: 0,
        suggestion: expect.stringContaining("Html"),
      }),
    );

    const outDir = join(root, "output", "html-box.superimg");
    await expect(
      runCompile(path, { target: "native", output: outDir, json: true }),
    ).rejects.toMatchObject({
      code: "NATIVE_UNPORTABLE",
      message: expect.stringMatching(/#embed-box.*Html/),
      details: expect.objectContaining({
        target: "native",
        portable: false,
        reasons: expect.arrayContaining([
          expect.objectContaining({ nodeId: "embed-box", reason: "Html" }),
        ]),
      }),
    });
    expect(existsSync(outDir)).toBe(false);
  }, 30_000);

  it("fails --target native check and compile when a template uses inlineCss or unsupported style:*", async () => {
    const { root, path } = await createTemplate("inline-css", `
      import { image, Frame, Fill, Text } from "@foxworth/superimg";
      export default image({
        size: { width: 320, height: 180 },
        inlineCss: ["body { letter-spacing: 0.05em; }"],
        render() {
          return Frame(
            { id: "stage", width: "fill", height: "fill" },
            Fill({ id: "bg", color: "#111827" }),
            Frame(
              { id: "shadow-card", width: 200, height: 80, style: { boxShadow: "0 4px 12px #000" } },
              Text({ id: "label", color: "#f8fafc" }, "Styled"),
            ),
          );
        },
      });
    `);

    const stdoutChunks: string[] = [];
    vi.spyOn(console, "log").mockImplementation((value) => {
      stdoutChunks.push(String(value));
    });
    await checkCommand(path, { target: "native" });
    expect(process.exitCode).toBe(1);
    const cliReport = JSON.parse(stdoutChunks.at(-1)!);
    expect(cliReport.ok).toBe(false);
    expect(cliReport.issues).toContainEqual(
      expect.objectContaining({
        severity: "error",
        code: "NATIVE_UNPORTABLE",
        frame: 0,
        details: expect.objectContaining({ target: "native", reason: "inlineCss" }),
      }),
    );
    expect(cliReport.issues).toContainEqual(
      expect.objectContaining({
        severity: "error",
        code: "NATIVE_UNPORTABLE",
        nodeId: "shadow-card",
        frame: 0,
        details: expect.objectContaining({ target: "native", reason: "style:boxShadow" }),
      }),
    );

    const outDir = join(root, "output", "inline-css.superimg");
    const compileStdout: string[] = [];
    vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      compileStdout.push(String(chunk));
      return true;
    });
    vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
      throw new Error(`EXIT:${code ?? 0}`);
    }) as never);

    await expect(
      compileCommand(path, { target: "native", output: outDir, json: true }),
    ).rejects.toThrow("EXIT:1");
    expect(existsSync(outDir)).toBe(false);
    const errorPayload = JSON.parse(compileStdout.at(-1)!);
    expect(errorPayload).toMatchObject({
      schemaVersion: 0,
      ok: false,
      error: {
        code: "NATIVE_UNPORTABLE",
        details: {
          target: "native",
          portable: false,
          reasons: expect.arrayContaining([
            expect.objectContaining({ reason: "inlineCss" }),
            expect.objectContaining({ nodeId: "shadow-card", reason: "style:boxShadow" }),
          ]),
        },
      },
    });
  }, 30_000);

  it("emits typed Swift Inputs bindings with --swift-out and Zero-JS timeline.sidl.json with --zero-js", async () => {
    const outRoot = await mkdtemp(join(tmpdir(), "superimg-native-codegen-"));
    roots.push(outRoot);
    const outDir = join(outRoot, "interactive.superimg");
    const swiftDir = join(outRoot, "GeneratedSwift");
    const interactiveFixture = join(REPO_ROOT, "tests/native-e2e/fixtures/04-interactive-state-machine.media.ts");

    const compileReport = await runCompile(interactiveFixture, {
      target: "native",
      output: outDir,
      swiftOut: swiftDir,
      zeroJs: true,
      json: true,
    });
    expect(compileReport.ok).toBe(true);
    expect(compileReport.swiftBindingPath).toBeDefined();
    expect(existsSync(compileReport.swiftBindingPath!)).toBe(true);
    const swiftSrc = await readFile(compileReport.swiftBindingPath!, "utf8");
    expect(swiftSrc).toContain("public struct M04InteractiveStateMachineInputs");
    expect(swiftSrc).toContain("public var label: String");
    expect(swiftSrc).toContain("public enum Theme: String");
    expect(swiftSrc).toContain("public enum Trigger: String");
    expect(compileReport.zeroJsTimelinePath).toBeDefined();
    expect(existsSync(compileReport.zeroJsTimelinePath!)).toBe(true);
  }, 30_000);

  it.each([24, 60])("checks every encoded frame of a loop at %i fps, including a one-frame jump", async fps => {
    const { root, path } = await createTemplate("loop", `
      import { video, Frame } from "@foxworth/superimg";
      export default video({
        size: { width: 320, height: 180 }, fps: ${fps}, duration: "121f", temporal: "loop",
        render(ctx) {
          return Frame({ width: 320, height: 180 },
            Frame({ id: "dot", width: 5, height: 5, fill: "#123456",
              x: ctx.time.frame === 1 ? 200 : ctx.time.next }));
        },
      });
    `);
    const report = await runCompile(path, { target: "native", zeroJs: true, output: join(root, "loop.superimg") });
    expect(report).toMatchObject({ zeroJsStatus: "exact", zeroJsFramesChecked: 121 });
    const timeline = JSON.parse(await readFile(report.zeroJsTimelinePath!, "utf8"));
    expect(timeline.duration).toBeCloseTo(121 / fps, 12);
    expect(timeline.fps).toBe(fps);
    for (let i = 0; i < 121; i++) {
      const frame = evaluateNativeTimeline(timeline, i / fps);
      expect(frame.ops[0]!.bounds.x).toBeCloseTo(i === 1 ? 200 : (i + 1) % 121, 9);
    }
  }, 30_000);

  it("keeps the artifact but publishes no timeline when a transient node appears between old samples", async () => {
    const { root, path } = await createTemplate("flash", `
      import { video, Frame } from "@foxworth/superimg";
      export default video({
        size: { width: 100, height: 100 }, fps: 60, duration: "121f",
        render(ctx) {
          return Frame({ id: "stage", width: 100, height: 100, fill: "#000000" },
            ctx.time.frame === 1 ? Frame({ id: "flash", width: 10, height: 10, fill: "#ffffff" }) : null);
        },
      });
    `);
    const report = await runCompile(path, { target: "native", zeroJs: true, output: join(root, "flash.superimg") });
    expect(report).toMatchObject({ ok: true, zeroJsStatus: "unsupported", zeroJsReason: "DYNAMIC_TOPOLOGY_COUNT" });
    expect(report.zeroJsTimelinePath).toBeUndefined();
    expect(existsSync(join(report.path, "timeline.sidl.json"))).toBe(false);
    expect(existsSync(join(report.path, "program.mjs"))).toBe(true);
  }, 30_000);

  it("compiles prepared.json into the .superimg bundle with --prepared and --prepared-options", async () => {
    const outRoot = await mkdtemp(join(tmpdir(), "superimg-native-prepared-"));
    roots.push(outRoot);
    const outDir = join(outRoot, "LaunchCard.superimg");
    const launchCard = join(REPO_ROOT, "examples/apple-swiftui-demo/scene/LaunchCard.media.ts");
    const optionsFile = join(REPO_ROOT, "examples/apple-swiftui-demo/scene/LaunchCard.options.json");

    const report = await runCompile(launchCard, {
      target: "native",
      output: outDir,
      preparedOptions: optionsFile,
      json: true,
    });
    expect(report).toMatchObject({
      ok: true,
      target: "native",
      nativePortable: true,
      preparedStatus: "exact",
      preparedFrames: 180,
    });
    expect(report.preparedScenePath).toBe(join(outDir, "prepared.json"));
    expect(existsSync(report.preparedScenePath!)).toBe(true);
    expect(report.preparedVariants?.length).toBe(6);
    const prepared = JSON.parse(await readFile(report.preparedScenePath!, "utf8"));
    expect(prepared.version).toBe(1);
    expect(prepared.frames).toBe(180);
    expect(prepared.fps).toBe(60);

    // Verify prepared.json is hashed inside artifact.json and passes full manifest verification.
    const verified = await readMediaArtifact(outDir);
    expect(verified.manifest.artifactHash).toBe(report.artifactHash);
    expect(verified.manifest.files.some((file) => file.path === "prepared.json")).toBe(true);
    await writeFile(report.preparedScenePath!, '{"tampered":true}', "utf8");
    await expect(readMediaArtifact(outDir)).rejects.toThrow(/mismatch/i);
  }, 60_000);

  it("keeps the .superimg artifact and reports unsupported when --prepared cannot prepare a looping scene", async () => {
    const { root, path } = await createTemplate("loop-prepared", `
      import { video, Frame } from "@foxworth/superimg";
      export default video({
        size: { width: 120, height: 120 }, fps: 30, duration: "10f", temporal: "loop",
        render(ctx) {
          return Frame({ id: "stage", width: 120, height: 120, fill: "#000000" },
            Frame({ id: "dot", width: 8, height: 8, fill: "#ffffff", x: ctx.time.frame * 4 }));
        },
      });
    `);
    const report = await runCompile(path, {
      target: "native",
      prepared: true,
      output: join(root, "loop-prepared.superimg"),
    });
    expect(report.ok).toBe(true);
    expect(report.preparedStatus).toBe("unsupported");
    expect(report.preparedReason).toBeTruthy();
    expect(report.preparedScenePath).toBeUndefined();
    expect(existsSync(join(report.path, "prepared.json"))).toBe(false);
    expect(existsSync(join(report.path, "program.mjs"))).toBe(true);
  }, 30_000);

  it("rejects unknown --target values", async () => {
    await expect(
      runCheck(HELLO_WORLD_PATH, { target: "ios" as "web" }),
    ).rejects.toMatchObject({ code: "INVALID_TARGET" });

    await expect(
      runCompile(HELLO_WORLD_PATH, { target: "ios" as "web" }),
    ).rejects.toMatchObject({ code: "INVALID_TARGET" });
  }, 30_000);
});
