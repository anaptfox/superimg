import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { bundleTemplate } from "@superimg/core/bundler";
import { createRevisionApproval } from "@foxworth/sigil/host";
import {
  attributeProposals,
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
import type { SuperImgPluginAskSelection } from "./host.js";

function checkRequestOnlyAskTypes(): void {
  const proposalOnly: SuperImgPluginAskSelection = { request: ["proposeEdit"] };
  void proposalOnly;
  // @ts-expect-error proposeEdit has no direct host implementation by design
  const unsafe: SuperImgPluginAskSelection = { direct: ["proposeEdit"] };
  void unsafe;
}
void checkRequestOnlyAskTypes;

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
  it("gives each runner managed temporary images under imageRoot and removes them on close", async () => {
    const project = makeTempDir("superimg-plugin-images-project-");
    const imageRoot = makeTempDir("superimg-plugin-images-root-");
    const host = createSuperImgPluginHost({ projectRoot: project, imageRoot });

    await host.registerPlugin({
      id: "demo.image-cache",
      version: "1.0.0",
      source: `export default { transform(input) { return { code: input.sourceText }; } };`,
      realizedExports: ["transform"],
    });

    const owned = readdirSync(imageRoot);
    expect(owned).toHaveLength(1);
    expect(readdirSync(join(imageRoot, owned[0]!)).some((file) => file.endsWith(".cjs"))).toBe(true);

    // A registration that fails after building releases its runner's temporary images.
    await expect(
      host.registerPlugin({
        id: "demo.bad-direct-images",
        version: "1.0.0",
        source: `export default {};`,
        asks: { direct: ["proposeEdit"] as never },
      }),
    ).rejects.toThrow();
    expect(readdirSync(imageRoot)).toEqual(owned);

    await host.close();
    await host.close();
    expect(readdirSync(imageRoot)).toEqual([]);
    await expect(
      host.registerPlugin({ id: "demo.after-close", version: "1.0.0", source: `export default {};` }),
    ).rejects.toThrow(/closed/);
  });

  it("keeps a caller-owned persistent imageDir after close and refuses mixing it with imageRoot", async () => {
    const project = makeTempDir("superimg-plugin-image-dir-project-");
    const imageDir = makeTempDir("superimg-plugin-image-dir-");
    expect(() => createSuperImgPluginHost({ projectRoot: project, imageDir, imageRoot: imageDir })).toThrow(/imageDir/);

    const host = createSuperImgPluginHost({ projectRoot: project, imageDir });
    await host.registerPlugin({
      id: "demo.persistent-images",
      version: "1.0.0",
      source: `export default { describe(input) { return { title: input.sourcePath }; } };`,
      realizedExports: ["describe"],
    });
    expect(await host.describeSource("a.card")).toEqual([{ pluginId: "demo.persistent-images", title: "a.card" }]);
    await host.close();
    expect(readdirSync(imageDir).some((file) => file.endsWith(".cjs"))).toBe(true);
  });

  it("enforces projectRoot containment against traversal, dotfiles, and symlink escapes via createContainedFs", () => {
    const outer = makeTempDir("superimg-outer-");
    const project = makeTempDir("superimg-proj-");
    const secretFile = join(outer, "secret.txt");
    writeFileSync(secretFile, "TOP_SECRET");
    writeFileSync(join(project, "notes.txt"), "safe content");
    writeFileSync(join(project, ".env"), "SECRET_TOKEN=123");
    symlinkSync(secretFile, join(project, "escape-link.txt"));

    expect(resolveContainedProjectFile(project, "notes.txt")).toContain("notes.txt");
    expect(() => resolveContainedProjectFile(project, "../secret.txt")).toThrow(/escapes root/);
    expect(() => resolveContainedProjectFile(project, "escape-link.txt")).toThrow(/resolves outside root/);
    expect(() => resolveContainedProjectFile(project, ".env")).toThrow(/Dotfile/);
  });

  it("blocks dotfiles and absolute paths in guest readProjectFile asks and reports scanned + containment metadata", async () => {
    const project = makeTempDir("superimg-contained-ask-");
    writeFileSync(join(project, "safe.txt"), "hello");
    writeFileSync(join(project, ".env"), "API_KEY=secret");

    const host = createSuperImgPluginHost({ projectRoot: project });
    try {
      const info = await host.registerPlugin({
        id: "demo.contained-ask",
        version: "1.0.0",
        source: `export default { describe() { return { title: "ok" }; } };`,
        realizedExports: ["describe"],
        asks: { direct: ["readProjectFile"] },
        reads: ["media.source", "project.files"],
      });

      expect(info.scanned).toBe(true);
      expect(info.containment).toEqual({
        fs: "readonly-image",
        childProcess: "blocked",
        worker: "blocked",
        addons: "blocked",
        net: "blocked",
        maxHeapMb: 128,
      });

      const okRes = await host.invokePluginAsk("demo.contained-ask", "readProjectFile", { path: "safe.txt" });
      expect(okRes.outcome.outcome).toBe("done");

      const dotRes = await host.invokePluginAsk("demo.contained-ask", "readProjectFile", { path: ".env" });
      expect(dotRes.outcome.outcome).toBe("unknown");

      const absRes = await host.invokePluginAsk("demo.contained-ask", "readProjectFile", {
        path: join(project, "safe.txt"),
      });
      expect(absRes.outcome.outcome).toBe("unknown");
    } finally {
      await host.close();
    }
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
        asks: { direct: ["readProjectFile"], request: ["proposeEdit"] },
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
          asks: { direct: ["proposeEdit"] as never },
        }),
      ).rejects.toThrow(/Could not bind/);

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
      const widenedRefused = await host.upgradePluginAsks("demo.card", {
        asks: { direct: ["readProjectFile", "recordFinding"], request: ["proposeEdit"] },
        reads: ["media.source", "project.files"],
      });
      expect(widenedRefused.status).toBe("needs-reapproval");
      if (widenedRefused.status === "needs-reapproval") {
        expect(widenedRefused.diff.needsReapproval).toBe(true);
      }

      // Explicit owner approval succeeds
      const widenedApproved = await host.upgradePluginAsks("demo.card", {
        asks: { direct: ["readProjectFile", "recordFinding"], request: ["proposeEdit"] },
        reads: ["media.source", "project.files"],
        approve: (review) => createRevisionApproval(review, "superimg-owner"),
      });
      expect(widenedApproved.status).toBe("upgraded");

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
          { fn: "describe", input: { sourcePath: "a.ts" } },
          { fn: "describe", input: { sourcePath: "a.ts" } },
        ],
      );
      expect(pureCheck.ok).toBe(true);

      const statefulCheck = await host.verifyPluginStateless(
        `let n = 0; export default { describe(x) { n += 1; return { title: x.sourcePath + ":" + n }; } };`,
        [
          { fn: "describe", input: { sourcePath: "a.ts" } },
          { fn: "describe", input: { sourcePath: "a.ts" } },
        ],
      );
      expect(statefulCheck.ok).toBe(false);
      expect(statefulCheck.mismatches.length).toBeGreaterThan(0);
    } finally {
      await host.close();
    }
  });

  it("keeps outcomes and proposal records scoped to concurrent transform operations", async () => {
    // No node_modules link: guest-only builds resolve @foxworth/sigil/mod from any working directory.
    const project = makeTempDir("superimg-plugin-concurrent-transforms-");
    const host = createSuperImgPluginHost({ projectRoot: project });
    try {
      await host.registerPlugin({
        id: "demo.concurrent",
        version: "1.0.0",
        source: `
          import { createAskBuilders } from "@foxworth/sigil/mod";
          type Inputs = { proposeEdit: { path: string; summary: string; patch: string } };
          const ask = createAskBuilders<Inputs>()({ proposeEdit: "request" });
          export default {
            async transform(input) {
              await Promise.resolve();
              return {
                code: input.filePath,
                asks: [ask.proposeEdit({ path: input.filePath, summary: "Review this file", patch: input.sourceText })],
              };
            },
          };
        `,
        extensions: [".card"],
        realizedExports: ["transform"],
        asks: { request: ["proposeEdit"] },
      });

      const [alpha, beta] = await Promise.all([
        host.transformSource(join(project, "alpha.card"), "alpha change"),
        host.transformSource(join(project, "beta.card"), "beta change"),
      ]);

      expect(alpha?.outcomes).toHaveLength(1);
      expect(beta?.outcomes).toHaveLength(1);
      expect(alpha?.filePath).toBe(join(project, "alpha.card"));
      expect(beta?.filePath).toBe(join(project, "beta.card"));
      expect(alpha?.outcomes[0]).toMatchObject({ ask: "proposeEdit", outcome: "proposed" });
      expect(beta?.outcomes[0]).toMatchObject({ ask: "proposeEdit", outcome: "proposed" });
      expect(alpha?.proposals).toHaveLength(1);
      expect(beta?.proposals).toHaveLength(1);
      expect(alpha?.unattributedProposals).toEqual([]);
      expect(beta?.unattributedProposals).toEqual([]);
      // Attribution follows the validated proposalRef, never array position.
      expect(alpha?.outcomes[0]).toMatchObject({
        proposalRef: { id: alpha?.proposals[0]?.id, proposalDigest: alpha?.proposals[0]?.proposalDigest },
      });
      expect(beta?.outcomes[0]).toMatchObject({
        proposalRef: { id: beta?.proposals[0]?.id, proposalDigest: beta?.proposals[0]?.proposalDigest },
      });
      expect(alpha?.proposals[0]?.id).not.toBe(beta?.proposals[0]?.id);
      expect(alpha?.proposals[0]?.preview).toMatchObject({ path: join(project, "alpha.card"), patch: "alpha change" });
      expect(beta?.proposals[0]?.preview).toMatchObject({ path: join(project, "beta.card"), patch: "beta change" });
      expect(alpha?.revision).toMatch(/^sha256:[a-f0-9]{64}$/);
      expect(beta?.revision).toMatch(/^sha256:[a-f0-9]{64}$/);
      expect(host.listProposals()).toHaveLength(2);
      expect(host.appliedEditCount()).toBe(0);
    } finally {
      await host.close();
    }
  });

  it("runs many concurrent transforms with zero applied edits and zero-ask transforms", async () => {
    const project = makeTempDir("superimg-plugin-many-transforms-");
    const host = createSuperImgPluginHost({ projectRoot: project });
    try {
      await host.registerPlugin({
        id: "demo.many",
        version: "1.0.0",
        source: `
          import { createAskBuilders } from "@foxworth/sigil/mod";
          const ask = createAskBuilders<{ proposeEdit: { path: string; summary: string; patch: string } }>()(["proposeEdit"], "request");
          export default {
            async transform(input) {
              await Promise.resolve();
              const quiet = input.sourceText.startsWith("quiet");
              return {
                code: input.sourceText,
                asks: quiet ? [] : [ask.proposeEdit({ path: input.filePath, summary: "s", patch: input.sourceText })],
              };
            },
          };
        `,
        extensions: [".card"],
        realizedExports: ["transform"],
        asks: { request: ["proposeEdit"] },
      });
      const names = Array.from({ length: 8 }, (_, i) => (i % 2 === 0 ? `loud-${i}` : `quiet-${i}`));
      const results = await Promise.all(names.map((name) => host.transformSource(join(project, `${name}.card`), name)));
      for (const [i, result] of results.entries()) {
        const quiet = names[i]!.startsWith("quiet");
        expect(result?.code).toBe(names[i]);
        expect(result?.outcomes).toHaveLength(quiet ? 0 : 1);
        expect(result?.proposals).toHaveLength(quiet ? 0 : 1);
        if (!quiet) expect(result?.proposals[0]?.preview).toMatchObject({ patch: names[i] });
      }
      expect(host.listProposals()).toHaveLength(4);
      expect(new Set(host.listProposals().map((record) => record.id)).size).toBe(4);
      expect(host.appliedEditCount()).toBe(0);
    } finally {
      await host.close();
    }
  });

  it("rejects a concurrent duplicate registration without leaking the losing runner", async () => {
    const project = makeTempDir("superimg-plugin-duplicate-");
    const imageRoot = makeTempDir("superimg-plugin-duplicate-images-");
    const host = createSuperImgPluginHost({ projectRoot: project, imageRoot });
    try {
      const register = () => host.registerPlugin({
        id: "demo.dup",
        version: "1.0.0",
        source: `export default { transform(input) { return { code: input.sourceText }; } };`,
        extensions: [".dup"],
        realizedExports: ["transform"],
      });
      const settled = await Promise.allSettled([register(), register()]);
      expect(settled.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(settled.filter((r) => r.status === "rejected")).toHaveLength(1);
      expect(readdirSync(imageRoot)).toHaveLength(1);
    } finally {
      await host.close();
    }
    expect(readdirSync(imageRoot)).toEqual([]);
  });

  it("refuses project-relative imports in guest-only source but bundles them with imports: \"project\" and entryPath", async () => {
    const project = makeTempDir("superimg-plugin-project-imports-");
    mkdirSync(join(project, "lib"));
    writeFileSync(join(project, "lib", "title.ts"), `export const title = (s: string): string => "T:" + s;\n`);
    writeFileSync(
      join(project, "entry.mod.ts"),
      `import { title } from "./lib/title.ts";\nexport default { describe(input: { sourcePath: string }) { return { title: title(input.sourcePath) }; } };\n`,
    );
    const source = `import { title } from "./lib/title.ts";
      export default { describe(input: { sourcePath: string }) { return { title: title(input.sourcePath) }; } };`;
    const host = createSuperImgPluginHost({ projectRoot: project });
    try {
      await expect(
        host.registerPlugin({ id: "demo.guest-only", version: "1.0.0", source, realizedExports: ["describe"] }),
      ).rejects.toThrow();
      await host.registerPlugin({ id: "demo.project", version: "1.0.0", source, imports: "project", realizedExports: ["describe"] });
      await host.registerPlugin({ id: "demo.entry", version: "1.0.0", entryPath: "entry.mod.ts", realizedExports: ["describe"] });
      expect(await host.describeSource("a.card")).toEqual([
        { pluginId: "demo.project", title: "T:a.card" },
        { pluginId: "demo.entry", title: "T:a.card" },
      ]);
    } finally {
      await host.close();
    }
  });

  it("attributes proposals only through a validated proposalRef and keeps missing refs unknown", () => {
    const record = { id: "superimg-proposal-1", proposalDigest: `sha256:${"a".repeat(64)}` } as never;
    const records = new Map([["superimg-proposal-1", record]]);
    const proposed = { ask: "proposeEdit", outcome: "proposed", proposal: { id: "superimg-proposal-1" } };

    expect(attributeProposals([{ ...proposed, proposalRef: { id: "superimg-proposal-1", proposalDigest: `sha256:${"a".repeat(64)}` } }], records))
      .toEqual({ proposals: [record], unattributed: [] });
    // Without a reference the raw outcome id is not trusted.
    expect(attributeProposals([proposed], records)).toEqual({ proposals: [], unattributed: [proposed] });
    expect(() => attributeProposals([{ ...proposed, proposalRef: { id: "superimg-proposal-1", proposalDigest: `sha256:${"b".repeat(64)}` } }], records))
      .toThrow(/digest/);
    expect(() => attributeProposals([{ ...proposed, proposalRef: { id: "superimg-proposal-9", proposalDigest: `sha256:${"a".repeat(64)}` } }], records))
      .toThrow(/no matching/);
    expect(() => attributeProposals([{ ...proposed, proposalRef: { id: 1 } }], records)).toThrow(/malformed/);
  });

  describe("guest helpers and receipt fingerprints", () => {
    function helperProject() {
      const project = makeTempDir("superimg-plugin-helpers-");
      mkdirSync(join(project, "lib"));
      writeFileSync(join(project, "lib", "title.ts"), `export const title = (s: string): string => "H:" + s;\n`);
      writeFileSync(
        join(project, "lib", "adapter.ts"),
        `export function wrap(guest: { describe(input: { sourcePath: string }): { title?: string } }) {\n` +
          `  return { describe: (input: { sourcePath: string }) => ({ title: "A:" + (guest.describe(input).title ?? "") }) };\n}\n`,
      );
      return project;
    }
    const source = `import { title } from "../lib/title.ts";
      export default { describe(input: { sourcePath: string }) { return { title: title(input.sourcePath) }; } };`;

    it("refuses helpers outside guest-only builds", async () => {
      const host = createSuperImgPluginHost({ projectRoot: helperProject() });
      try {
        await expect(host.registerPlugin({
          id: "demo.project-helpers", version: "1.0.0", source, imports: "project",
          helpers: { "../lib/title.ts": "lib/title.ts" }, realizedExports: ["describe"],
        })).rejects.toThrow(/guest-only/);
      } finally {
        await host.close();
      }
    });

    it("imports exactly the allowed project helpers, resolved from projectRoot", async () => {
      const host = createSuperImgPluginHost({ projectRoot: helperProject() });
      try {
        await host.registerPlugin({
          id: "demo.helpers", version: "1.0.0", source, realizedExports: ["describe"],
          helpers: { "../lib/title.ts": "lib/title.ts" },
        });
        expect(await host.describeSource("a.card")).toEqual([{ pluginId: "demo.helpers", title: "H:a.card" }]);
        // A helper list replaces the SDK default unless "@foxworth/sigil/mod" is opted back in.
        await expect(host.registerPlugin({
          id: "demo.helpers-no-sdk", version: "1.0.0", realizedExports: ["describe"],
          source: `import { createAskBuilders } from "@foxworth/sigil/mod"; void createAskBuilders; export default { describe() { return {}; } };`,
          helpers: { "../lib/title.ts": "lib/title.ts" },
        })).rejects.toThrow();
        await host.registerPlugin({
          id: "demo.helpers-sdk", version: "1.0.0", realizedExports: ["describe"],
          source: `import { createAskBuilders } from "@foxworth/sigil/mod"; void createAskBuilders; export default { describe() { return { title: "sdk" }; } };`,
          helpers: { "../lib/title.ts": "lib/title.ts", "@foxworth/sigil/mod": true },
        });
      } finally {
        await host.close();
      }
    });

    it("wraps a guest-only source with a project adapter export", async () => {
      const host = createSuperImgPluginHost({ projectRoot: helperProject() });
      try {
        await host.registerPlugin({
          id: "demo.adapter", version: "1.0.0", realizedExports: ["describe"],
          source: `export default { describe(input: { sourcePath: string }) { return { title: input.sourcePath }; } };`,
          adapter: { path: "lib/adapter.ts", export: "wrap" },
        });
        expect(await host.describeSource("a.card")).toEqual([{ pluginId: "demo.adapter", title: "A:a.card" }]);
      } finally {
        await host.close();
      }
    });

    it("prints the reviewed bundle digest in the formatted receipt", async () => {
      const host = createSuperImgPluginHost({ projectRoot: helperProject() });
      try {
        const info = await host.registerPlugin({
          id: "demo.fingerprint", version: "1.0.0", realizedExports: ["describe"],
          source: `export default { describe() { return {}; } };`,
        });
        expect(info.formattedReceipt).toContain(info.bundleSha256);
        expect(host.listPlugins()[0]?.formattedReceipt).toContain(info.bundleSha256);
      } finally {
        await host.close();
      }
    });
  });

  describe("stateful step plugins (runLocked)", () => {
    // A counter whose step reads a project file between computing and returning its state,
    // widening the gap between the export and the save that runLocked must cover.
    const counterSource = `
      export default {
        async step(input) {
          const before = input.state === null ? 0 : input.state.count;
          await Promise.resolve();
          if (input.event.big) return { state: { count: before, blob: "x".repeat(4096) } };
          return {
            state: { count: before + 1, last: input.event.label ?? null },
            asks: [
              { ask: "readProjectFile", mode: "direct", input: { path: "notes.txt" } },
              ...(input.event.propose ? [{ ask: "proposeEdit", mode: "request", input: { path: "notes.txt", summary: "step " + (before + 1), patch: "+" } }] : []),
            ],
            findings: [{ severity: "info", code: "STEP", message: "count " + (before + 1) }],
          };
        },
        inspectorView(input) {
          return { blocks: [{ kind: "count", value: input.state === null ? 0 : input.state.count }] };
        },
      };
    `;

    async function counterHost() {
      const project = makeTempDir("superimg-plugin-step-");
      writeFileSync(join(project, "notes.txt"), "notes");
      const host = createSuperImgPluginHost({ projectRoot: project });
      await host.registerPlugin({
        id: "demo.counter",
        version: "1.0.0",
        source: counterSource,
        realizedExports: ["step", "inspectorView"],
        asks: { direct: ["readProjectFile"], request: ["proposeEdit"] },
        reads: ["project.files", "plugin.state"],
        maxStateBytes: 1024,
      });
      return host;
    }

    it("serializes concurrent steps on one scope so no update is lost", async () => {
      const host = await counterHost();
      try {
        const results = await Promise.all(
          Array.from({ length: 5 }, (_, i) => host.stepPlugin("demo.counter", { scope: "project", event: { label: `e${i}` } })),
        );
        expect(results.map((r) => (r.state as { count: number }).count).sort()).toEqual([1, 2, 3, 4, 5]);
        expect(host.getPluginState("demo.counter", "project")).toMatchObject({ count: 5 });
        for (const result of results) {
          expect(result.committed).toBe(true);
          expect(result.outcomes).toHaveLength(1);
          expect(result.outcomes[0]).toMatchObject({ ask: "readProjectFile", outcome: "done" });
          expect(result.findings[0]).toMatchObject({ code: "STEP", source: "plugin" });
        }
      } finally {
        await host.close();
      }
    });

    it("keeps scopes independent and exposes committed state to inspector views", async () => {
      const host = await counterHost();
      try {
        await Promise.all([
          host.stepPlugin("demo.counter", { scope: "take-a", event: {} }),
          host.stepPlugin("demo.counter", { scope: "take-a", event: {} }),
          host.stepPlugin("demo.counter", { scope: "take-b", event: {} }),
        ]);
        expect(host.getPluginState("demo.counter", "take-a")).toMatchObject({ count: 2 });
        expect(host.getPluginState("demo.counter", "take-b")).toMatchObject({ count: 1 });
        expect(host.getPluginState("demo.counter", "take-c")).toBeNull();
        expect(await host.getInspectorView("demo.counter", { scopeKey: "take-a", frame: 0, seconds: 0 }))
          .toEqual({ blocks: [{ kind: "count", value: 2 }] });
        await host.stepPlugin("demo.counter", { scope: "take-a", event: {} });
        // The view input carries state, so a new commit is not served from the old cache entry.
        expect(await host.getInspectorView("demo.counter", { scopeKey: "take-a", frame: 0, seconds: 0 }))
          .toEqual({ blocks: [{ kind: "count", value: 3 }] });
      } finally {
        await host.close();
      }
    });

    it("skips the save when shouldCommit declines, and rejects oversized state", async () => {
      const host = await counterHost();
      try {
        await host.stepPlugin("demo.counter", { scope: "project", event: {} });
        const declined = await host.stepPlugin("demo.counter", { scope: "project", event: {}, shouldCommit: () => false });
        expect(declined.committed).toBe(false);
        expect(declined.state).toMatchObject({ count: 2 });
        expect(host.getPluginState("demo.counter", "project")).toMatchObject({ count: 1 });

        await expect(host.stepPlugin("demo.counter", { scope: "project", event: { big: true } })).rejects.toThrow();
        expect(host.getPluginState("demo.counter", "project")).toMatchObject({ count: 1 });
      } finally {
        await host.close();
      }
    });

    it("attributes step proposals by proposalRef without applying edits, and restores saved state", async () => {
      const host = await counterHost();
      try {
        const [first, second] = await Promise.all([
          host.stepPlugin("demo.counter", { scope: "project", event: { propose: true } }),
          host.stepPlugin("demo.counter", { scope: "project", event: { propose: true } }),
        ]);
        expect(first!.proposals).toHaveLength(1);
        expect(second!.proposals).toHaveLength(1);
        expect(first!.unattributedProposals).toEqual([]);
        expect(new Set([first!.proposals[0]!.preview, second!.proposals[0]!.preview].map((p) => (p as { summary: string }).summary)))
          .toEqual(new Set(["step 1", "step 2"]));
        expect(host.appliedEditCount()).toBe(0);

        host.restorePluginState("demo.counter", "restored", { count: 41 });
        expect((await host.stepPlugin("demo.counter", { scope: "restored", event: {} })).state).toMatchObject({ count: 42 });
        expect(host.clearPluginState("demo.counter", "restored")).toBe(true);
        expect(host.getPluginState("demo.counter", "restored")).toBeNull();
      } finally {
        await host.close();
      }
    });

    it("refuses step on a plugin that does not realize it", async () => {
      const project = makeTempDir("superimg-plugin-stateless-");
      const host = createSuperImgPluginHost({ projectRoot: project });
      try {
        await host.registerPlugin({ id: "demo.pure", version: "1.0.0", source: `export default { describe() { return {}; } };`, realizedExports: ["describe"] });
        await expect(host.stepPlugin("demo.pure", { scope: "project", event: {} })).rejects.toThrow(/does not realize/);
      } finally {
        await host.close();
      }
    });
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
      asks: { request: ["proposeEdit"] },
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
