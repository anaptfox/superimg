import { describe, expect, it } from "vitest";
import { ask, defineStep, defineTransform, type SuperImgPluginAsk } from "./plugin-authoring.js";

describe("plugin authoring helpers", () => {
  it("contextually types a transform and keeps request builders typed", async () => {
    const transform = defineTransform((input) => ({
      code: input.sourceText,
      loader: "js" as const,
      asks: [ask.proposeEdit({ path: input.filePath, summary: "Review source", patch: input.sourceText })],
    }));

    const result = await transform({ filePath: "scene.media.ts", sourceText: "export default {}", ext: ".ts", projectRoot: "/project" });
    expect(result.code).toBe("export default {}");
    expect(result.asks?.[0]).toEqual({
      ask: "proposeEdit",
      mode: "request",
      input: { path: "scene.media.ts", summary: "Review source", patch: "export default {}" },
    });

    // @ts-expect-error request payload keys remain checked at the authoring boundary
    ask.proposeEdit({ path: "scene.media.ts", summary: "Review source", patch: 3 });

    const directEdit: ReturnType<typeof ask.proposeEdit> = {
      ask: "proposeEdit",
      // @ts-expect-error proposal constructors cannot be selected as direct asks
      mode: "direct",
      input: { path: "scene.media.ts", summary: "Review source", patch: "..." },
    };
    expect(directEdit.mode).toBe("direct");

    // The derived union accepts each builder's output and still rejects a direct proposal.
    const fromBuilder: SuperImgPluginAsk = ask.readProjectFile({ path: "theme.txt" });
    expect(fromBuilder.mode).toBe("direct");
    // @ts-expect-error SuperImgPluginAsk keeps proposeEdit request-only
    const unsafe: SuperImgPluginAsk = { ask: "proposeEdit", mode: "direct", input: { path: "a", summary: "b", patch: "c" } };
    void unsafe;
  });

  it("types a stateful step with its own state and event", async () => {
    const step = defineStep<{ count: number }, { by: number }>((input) => ({
      state: { count: (input.state?.count ?? 0) + input.event.by },
    }));
    expect(await step({ scopeKey: "project", state: null, event: { by: 2 } })).toEqual({ state: { count: 2 } });
    // @ts-expect-error the returned state must match the declared State
    defineStep<{ count: number }>(() => ({ state: { count: "two" } }));
  });
});
