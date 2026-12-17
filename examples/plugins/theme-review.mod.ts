import { ask, defineTransform } from "@foxworth/superimg-node/plugin-authoring";

export default {
  transform: defineTransform((input) => ({
    code: input.sourceText,
    loader: "ts",
    asks: [
      ask.proposeEdit({
        path: input.filePath,
        summary: "Review this media source",
        patch: input.sourceText,
      }),
    ],
  })),
};
