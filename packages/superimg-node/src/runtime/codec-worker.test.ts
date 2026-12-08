import { describe, expect, it } from "vitest";
import {
  buildCodecSubprocessEnv,
  resolveCodecWorkerMode,
  runCodecSubprocessEval,
} from "./codec-worker.js";

describe("codecWorker mode and Electron subprocess isolation", () => {
  it("auto-selects subprocess under Electron and inline under plain Node", () => {
    expect(resolveCodecWorkerMode("auto", { node: "22.12.0" })).toBe("inline");
    expect(resolveCodecWorkerMode("auto", { node: "22.12.0", electron: "35.0.0" })).toBe("subprocess");
    expect(resolveCodecWorkerMode("inline", { node: "22.12.0", electron: "35.0.0" })).toBe("inline");
    expect(resolveCodecWorkerMode("subprocess", { node: "22.12.0" })).toBe("subprocess");
  });

  it("sets ELECTRON_RUN_AS_NODE=1 when spawning from Electron", () => {
    const plainEnv = buildCodecSubprocessEnv({ PATH: "/usr/bin" }, { node: "22.12.0" });
    expect(plainEnv.ELECTRON_RUN_AS_NODE).toBeUndefined();

    const electronEnv = buildCodecSubprocessEnv({ PATH: "/usr/bin" }, { node: "22.12.0", electron: "35.0.0" });
    expect(electronEnv.ELECTRON_RUN_AS_NODE).toBe("1");
  });

  it("executes an isolated Node subprocess and parses its JSON result", async () => {
    const result = await runCodecSubprocessEval<{ ok: boolean; pid: number }>(
      "console.log(JSON.stringify({ ok: true, pid: process.pid }));",
    );
    expect(result.ok).toBe(true);
    expect(result.pid).not.toBe(process.pid);
  });
});
