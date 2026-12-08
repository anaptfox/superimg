import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { bundleTemplate } from "@superimg/core/bundler";
import {
  contribute,
  createRelease,
  createSuperImgPackHost,
  createSuperImgPluginHost,
  defineKind,
  defineMediaLib,
  definePack,
  destinationPresetKind,
  motionTasteKind,
  readRelease,
  resolveContainedProjectFile,
  reviewPresetKind,
  SUPERIMG_DATA_PACK_KINDS,
  SUPERIMG_PACK_FORMAT,
  themeTokensKind,
} from "./index.js";
import { prepareProjectExtensions } from "../config/index.js";

const tempDirs: string[] = [];
function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("Sigil Layer 1: Data-only Packs", () => {
  it("builds and verifies canonical SHA-256 data-only releases and refuses executable kinds", () => {
    const packHost = createSuperImgPackHost();
    const pack = definePack({
      id: "studio.crisp",
      name: "Crisp Studio Pack",
      version: "1.0.0",
      contributes: [
        contribute(motionTasteKind, "crisp-timing", {
          enterMs: 280,
          exitMs: 200,
          staggerCapMs: 420,
          defaultEasing: "easeOutCubic",
        }),
        contribute(themeTokensKind, "crisp-colors", {
          colors: { bg: "#0b1020", ink: "#f8fafc", accent: "#38bdf8" },
        }),
        contribute(destinationPresetKind, "square-hd", {
          width: 1080,
          height: 1080,
          fps: 30,
          format: "mp4",
        }),
        contribute(reviewPresetKind, "tight-craft", {
          sampleCount: 8,
          clutterLimit: 14,
        }),
      ],
    });

    const check = packHost.check(pack);
    expect(check.ok).toBe(true);

    const release = createRelease(pack, {}, { format: SUPERIMG_PACK_FORMAT, kinds: SUPERIMG_DATA_PACK_KINDS });
    expect(release.format).toBe(SUPERIMG_PACK_FORMAT);
    expect(release.sha256).toMatch(/^[a-f0-9]{64}$/);

    const roundTripped = readRelease(JSON.stringify(release), {
      format: SUPERIMG_PACK_FORMAT,
      kinds: SUPERIMG_DATA_PACK_KINDS,
    });
    expect(roundTripped.pack.id).toBe("studio.crisp");

    // Unknown typo key gives nearestKey fix suggestion
    const typoPack = definePack({
      id: "studio.typo",
      name: "Typo Pack",
      version: "1.0.0",
      contributes: [
        contribute(motionTasteKind, "bad", { enterMss: 300 } as unknown as { enterMs: number }),
      ],
    });
    const typoCheck = packHost.check(typoPack);
    expect(typoCheck.ok).toBe(false);
    expect(typoCheck.problems.some((p) => p.message.includes('Did you mean "enterMs"'))).toBe(true);

    // Executable/unregistered kind is refused by createRelease
    const execKind = defineKind<"executable-mod", { code: string }>({
      kind: "executable-mod",
      summary: "Executable code",
      check: () => [],
    });
    const execPack = definePack({
      id: "studio.exec",
      name: "Exec Pack",
      version: "1.0.0",
      contributes: [contribute(execKind, "rogue", { code: "process.exit(1)" })],
    });
    expect(() =>
      createRelease(execPack, {}, { format: SUPERIMG_PACK_FORMAT, kinds: SUPERIMG_DATA_PACK_KINDS }),
    ).toThrow();
  });
});

describe("Sigil Layer 2: Sealed Plugin Host, Containment, Request-Only Edits & Config", () => {
  it("enforces projectRoot containment against traversal and symlink escapes", () => {
    const outer = makeTempDir("superimg-outer-");
    const project = makeTempDir("superimg-proj-");
    const secretFile = join(outer, "secret.txt");
    writeFileSync(secretFile, "TOP_SECRET");
    writeFileSync(join(project, "notes.txt"), "safe content");
    symlinkSync(secretFile, join(project, "escape-link.txt"));

    expect(resolveContainedProjectFile(project, "notes.txt")).toContain("notes.txt");
    expect(() => resolveContainedProjectFile(project, "../secret.txt")).toThrow(/path_outside_project/);
    expect(() => resolveContainedProjectFile(project, "escape-link.txt")).toThrow(/path_outside_project/);
  });

  it("runs sealed transform/check/describe/inspectorView, enforces request-only proposeEdit, refuses silent ask widening, and verifies statelessness", async () => {
    const project = makeTempDir("superimg-plugin-host-");
    writeFileSync(join(project, "theme.txt"), "#38bdf8");

    const pluginSource = `
      export default {
        transform(input) {
          const title = input.sourceText.trim();
          return {
            code: \`export default { config: { width: 800, height: 600 }, render() { return \${JSON.stringify(title)}; } };\`,
            loader: "js",
            dependencies: ["theme.txt"],
            asks: [
              { ask: "readProjectFile", input: { path: "theme.txt" } },
              { ask: "proposeEdit", mode: "request", input: { path: "theme.txt", summary: "Bump contrast", patch: "+#7dd3fc" } },
            ],
          };
        },
        check(input) {
          return {
            findings: [
              {
                severity: "info",
                code: "PLUGIN_OK",
                message: "Checked " + input.sourcePath + " (" + input.outline.length + " parts)",
                suggestion: "None",
              },
            ],
          };
        },
        describe(input) {
          return { title: "Described: " + input.sourcePath, metadata: { ok: true } };
        },
        inspectorView(input) {
          return { blocks: [{ kind: "metric", frame: input.frame, seconds: input.seconds }] };
        },
      };
    `;

    const host = createSuperImgPluginHost({ projectRoot: project });
    try {
      const info = await host.registerPlugin({
        id: "demo.card",
        version: "1.0.0",
        source: pluginSource,
        extensions: [".card"],
        uses: ["readProjectFile", { ask: "proposeEdit", mode: "request" }],
        reads: ["media.source", "project.files"],
      });

      expect(info.bundleSha256).toMatch(/^[a-f0-9]{64}$/);
      expect(info.formattedReceipt).toContain("read project files");
      expect(info.formattedReceipt).toContain("propose edits");

      // Direct binding of proposeEdit is forbidden
      await expect(
        host.registerPlugin({
          id: "demo.bad-direct",
          version: "1.0.0",
          source: pluginSource,
          uses: [{ ask: "proposeEdit", mode: "direct" }],
        }),
      ).rejects.toThrow(/mode: "request"/);

      // Transform executes in sealed isolate, records dependency sha256, and proposes edit without applying it
      const transformed = await host.transformSource(join(project, "hello.card"), "Hello World");
      expect(transformed).not.toBeNull();
      expect(transformed!.code).toContain("Hello World");
      expect(transformed!.dependencies).toHaveLength(1);
      expect(transformed!.dependencies[0]!.sha256).toMatch(/^[a-f0-9]{64}$/);
      expect(transformed!.proposals).toHaveLength(1);
      expect(host.appliedEditCount()).toBe(0);

      // Check & describe work cleanly
      const findings = await host.runChecks("hello.card", {
        outline: [{ id: "main", label: "Main", startSeconds: 0, endSeconds: 2 }],
        frames: [],
      });
      expect(findings).toHaveLength(1);
      expect(findings[0]!.code).toBe("PLUGIN_OK");

      const described = await host.describeSource("hello.card");
      expect(described[0]!.title).toBe("Described: hello.card");

      // inspectorView is memoized via cacheViews
      const v1 = await host.getInspectorView("demo.card", { scopeKey: "s1", frame: 5, seconds: 0.2 });
      const v2 = await host.getInspectorView("demo.card", { scopeKey: "s1", frame: 5, seconds: 0.2 });
      expect(v1).toEqual(v2);
      expect(host.getStats("demo.card").hits).toBeGreaterThanOrEqual(1);

      // Silent permission widening is refused with needs-reapproval
      const widenedRefused = host.upgradePluginAsks("demo.card", {
        uses: ["readProjectFile", "recordFinding", { ask: "proposeEdit", mode: "request" }],
        reads: ["media.source", "project.files"],
      });
      expect(widenedRefused.status).toBe("needs-reapproval");
      expect(widenedRefused.diff?.needsReapproval).toBe(true);

      // Explicit owner approval succeeds
      const widenedApproved = host.upgradePluginAsks("demo.card", {
        uses: ["readProjectFile", "recordFinding", { ask: "proposeEdit", mode: "request" }],
        reads: ["media.source", "project.files"],
        allowWidening: true,
      });
      expect(widenedApproved.status).toBe("rebound");

      // Atomic hot-reload rebind clears view cache and uses new code
      await host.rebindPlugin("demo.card", {
        source: `export default { inspectorView(input) { return { blocks: [{ kind: "v2", frame: input.frame }] }; } };`,
      });
      const v3 = await host.getInspectorView("demo.card", { scopeKey: "s1", frame: 5, seconds: 0.2 });
      expect(v3).toEqual({ blocks: [{ kind: "v2", frame: 5 }] });

      // Stateless verification: pure passes, stateful fails
      const pureCheck = await host.verifyPluginStateless(
        `export default { describe(x) { return { title: "pure:" + x.sourcePath }; } };`,
        [
          { fn: "describe", args: [{ sourcePath: "a.ts" }] },
          { fn: "describe", args: [{ sourcePath: "a.ts" }] },
        ],
      );
      expect(pureCheck.ok).toBe(true);

      const statefulCheck = await host.verifyPluginStateless(
        `let n = 0; export default { describe(x) { n += 1; return { title: x.sourcePath + ":" + n }; } };`,
        [
          { fn: "describe", args: [{ sourcePath: "a.ts" }] },
          { fn: "describe", args: [{ sourcePath: "a.ts" }] },
        ],
      );
      expect(statefulCheck.ok).toBe(false);
      expect(statefulCheck.mismatches.length).toBeGreaterThan(0);
    } finally {
      await host.close();
    }
  });

  it("loads superimg.config.ts and wires Sigil transform plugins directly into bundleTemplate()", async () => {
    const project = makeTempDir("superimg-config-e2e-");
    writeFileSync(
      join(project, "superimg.config.ts"),
      `
      export default {
        packs: [
          {
            id: "local.taste",
            name: "Local Taste",
            version: "1.0.0",
            contributes: [
              { kind: "motion-taste", id: "snappy", value: { enterMs: 240, defaultEasing: "easeOutCubic" } },
            ],
          },
        ],
        plugins: [
          {
            id: "custom.dsl",
            version: "0.1.0",
            extensions: [".storycard"],
            realizedExports: ["transform"],
            source: \`
              export default {
                transform(input) {
                  const headline = input.sourceText.trim();
                  return {
                    code: \\\`export default {
                      config: { width: 1280, height: 720 },
                      sample: { headline: \\\${JSON.stringify(headline)} },
                      render(ctx) {
                        return {
                          $$typeof: "@foxworth/superimg/element",
                          type: "Frame",
                          props: { width: ctx.width, height: ctx.height },
                          children: [String(ctx.data.headline)],
                        };
                      }
                    };\\\`,
                    loader: "js",
                  };
                }
              };
            \`,
          },
        ],
      };
      `,
    );
    const customEntry = join(project, "intro.storycard");
    writeFileSync(customEntry, "Compiled through sealed Sigil plugin!");

    const ext = await prepareProjectExtensions(project);
    try {
      expect(ext.loaded.configPath).toBe(join(project, "superimg.config.ts"));
      expect(ext.packRegistry.get(motionTasteKind, "snappy")?.value.enterMs).toBe(240);
      expect(ext.rolldownPlugins).toHaveLength(1);

      const code = await bundleTemplate(customEntry, {
        plugins: ext.rolldownPlugins as never,
      });
      expect(code).toContain("Compiled through sealed Sigil plugin!");
    } finally {
      await ext.dispose();
    }
  });

  it("defineMediaLib() bundles plugin + packs + critic and preserves entity/origin provenance", async () => {
    const project = makeTempDir("superimg-medialib-");
    const tastePack = definePack({
      id: "walk.taste",
      name: "Walkthrough Taste",
      version: "1.0.0",
      contributes: [
        contribute(motionTasteKind, "walk", { enterMs: 280, defaultEasing: "easeOutCubic" }),
      ],
    });

    const lib = defineMediaLib({
      id: "demo.walkthrough",
      version: "0.1.0",
      extensions: ["walk.json"],
      packs: [tastePack],
      realizedExports: ["check", "describe"],
      uses: [{ ask: "proposeEdit", mode: "request" }],
      source: `
        export default {
          check(input) {
            return {
              findings: [{
                severity: "warning",
                code: "WALK_LONG_STEP",
                message: "Step exceeds pacing budget",
                entity: "step-1",
                sourceRef: input.sourcePath + "#L4",
                origin: { file: input.sourcePath, line: 4, blockId: "step-1" },
                partId: "step-1",
                atSeconds: 1.2,
              }],
            };
          },
          describe(input) {
            return { title: "Walk: " + input.sourcePath };
          },
        };
      `,
      critic: (ctx) => [
        {
          severity: "info",
          code: "WALK_CRITIC_RAN",
          message: `Checked ${ctx.outline.length} parts`,
          suggestion: "none",
        },
      ],
    });

    expect(lib.extensions).toEqual([".walk.json"]);
    expect(lib.toCraftCritic()).toBeTypeOf("function");

    const host = createSuperImgPluginHost({ projectRoot: project });
    const packHost = createSuperImgPackHost();
    try {
      const reg = await lib.registerWith(host, packHost);
      expect(reg.plugin?.id).toBe("demo.walkthrough");
      expect(reg.registeredPackIds).toEqual(["walk.taste"]);

      const findings = await host.runChecks("demo.walk.json", {
        outline: [{ id: "step-1", label: "Step 1", startSeconds: 0, endSeconds: 3 }],
        frames: [],
      });
      expect(findings).toHaveLength(1);
      expect(findings[0]?.entity).toBe("step-1");
      expect(findings[0]?.sourceRef).toBe("demo.walk.json#L4");
      expect(findings[0]?.origin).toEqual({ file: "demo.walk.json", line: 4, blockId: "step-1" });

      // Propose edit with pinId/entity/origin stays request-only
      const prop = await host.invokePluginAsk(
        "demo.walkthrough",
        "proposeEdit",
        {
          path: "demo.walk.json",
          summary: "Trim step 1 hold",
          patch: "--- a\n+++ b",
          pinId: "pin-1",
          entity: "step-1",
          origin: { file: "demo.walk.json", line: 4 },
        },
        "request",
      );
      expect(prop.outcome).toBeDefined();
      expect(host.appliedEditCount()).toBe(0);
      expect(host.listProposals()).toHaveLength(1);
      expect(host.listProposals()[0]?.preview).toMatchObject({
        path: "demo.walk.json",
        pinId: "pin-1",
        entity: "step-1",
        origin: { file: "demo.walk.json", line: 4 },
      });
    } finally {
      await host.close();
    }
  });
});
