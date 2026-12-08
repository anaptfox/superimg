//! Lazy CLI registration for speech & narration commands so `--version` / `--help`
//! never eagerly load `@foxworth/superimg-interactions` or `media-interactions`.

import type { Command } from "commander";
import type { SpeechProviderId } from "@foxworth/superimg-interactions";

interface NarrateOptions {
  json?: boolean;
  preview?: boolean;
  refresh?: boolean;
  piperModel?: string;
  piperExecutable?: string;
}

export function registerNarrationCommands(program: Command): void {
  const speech = program.command("speech").description(
    "Host speech providers and frozen audio",
  );
  speech
    .command("voices")
    .description("Discover an explicitly selected speech provider")
    .requiredOption("--provider <provider>", "macos-say, piper, or elevenlabs")
    .option("--piper-model <path>", "Installed Piper .onnx model")
    .option("--piper-executable <path>", "Piper executable")
    .option("--json", "Machine-readable result")
    .action(async (options: NarrateOptions & { provider: SpeechProviderId }) => {
      const { speechVoicesCommand } = await import("./narrate.js");
      await speechVoicesCommand(options.provider, options);
    });
  program
    .command("narrate")
    .description("Prepare frozen speech and a measured timing plan")
    .argument("<recipe>", "Narration JSON recipe")
    .option("--preview", "Validate and report intent without synthesis")
    .option(
      "--refresh",
      "Explicitly generate new speech instead of using cache",
    )
    .option("--piper-model <path>", "Installed Piper .onnx model")
    .option("--piper-executable <path>", "Piper executable")
    .option("--json", "Machine-readable result")
    .action(async (file: string, options: NarrateOptions) => {
      const { narrateCommand } = await import("./narrate.js");
      await narrateCommand(file, options);
    });
  program
    .command("narration-review")
    .description(
      "Verify a prepared narration bundle and write its offline review viewer",
    )
    .argument("<artifact-id>", "Prepared bundle directory under output/")
    .option(
      "--encoded-artifact <id>",
      "Encoded file under output/ to verify and include",
    )
    .option("--json", "Machine-readable result")
    .action(
      async (
        artifactId: string,
        options: { json?: boolean; encodedArtifact?: string },
      ) => {
        const { narrationReviewCommand } = await import("./narrate.js");
        await narrationReviewCommand(artifactId, options);
      },
    );
}
