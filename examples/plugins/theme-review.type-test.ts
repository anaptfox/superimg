import { ask, defineTransform, type SuperImgPluginAsk } from "@foxworth/superimg-node/plugin-authoring";

// @ts-expect-error SuperImg fixes proposeEdit to request mode
const directEdit: SuperImgPluginAsk = {
  ask: "proposeEdit",
  mode: "direct",
  input: { path: "scene.media.ts", summary: "Review source", patch: "..." },
};

defineTransform((input) => ({
  code: input.sourceText,
  // @ts-expect-error defineTransform also rejects a direct proposal in its output
  asks: [{ ask: "proposeEdit", mode: "direct", input: { path: input.filePath, summary: "Review source", patch: "..." } }],
}));

void directEdit;
void ask;
