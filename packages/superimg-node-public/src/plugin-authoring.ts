import { createAskBuilders, type AskOf } from "@foxworth/sigil/mod";

/** JSON values accepted across the sealed plugin boundary. */
export type PluginJson =
  | null
  | boolean
  | number
  | string
  | PluginJson[]
  | { [key: string]: PluginJson };

type PluginJsonObject = { [key: string]: PluginJson };

export type SuperImgTransformInput = PluginJsonObject & {
  readonly filePath: string;
  readonly sourceText: string;
  readonly ext: string;
  readonly projectRoot: string;
  readonly data?: PluginJson;
}

export interface SuperImgPluginAskInputs {
  readonly readProjectFile: PluginJsonObject & { readonly path: string };
  readonly recordFinding: PluginJsonObject & {
    readonly severity: "info" | "warning" | "error";
    readonly code: string;
    readonly message: string;
    readonly suggestion?: string;
    readonly atSeconds?: number;
    readonly partId?: string;
    readonly entity?: string;
    readonly sourceRef?: string;
    readonly origin?: {
      readonly file: string;
      readonly line?: number;
      readonly column?: number;
      readonly path?: string;
      readonly blockId?: string;
    };
  };
  readonly proposeEdit: PluginJsonObject & {
    readonly path: string;
    readonly summary: string;
    readonly patch: string;
    readonly pinId?: string;
    readonly entity?: string;
    readonly origin?: {
      readonly file: string;
      readonly line?: number;
      readonly column?: number;
      readonly path?: string;
      readonly blockId?: string;
    };
  };
}

/** Constructors for SuperImg's host asks; edit proposals are request-only. */
export const ask = createAskBuilders<SuperImgPluginAskInputs>()({
  readProjectFile: "direct",
  recordFinding: "direct",
  proposeEdit: "request",
});

/** One ask a SuperImg plugin may emit, derived from the selected builders (mode and payload per alias). */
export type SuperImgPluginAsk = PluginJsonObject & AskOf<typeof ask>;

export type SuperImgTransformOutput = PluginJsonObject & {
  readonly code: string;
  readonly loader?: "ts" | "js";
  readonly dependencies?: string[];
  readonly findings?: PluginJson[];
  readonly asks?: SuperImgPluginAsk[];
};

export type SuperImgTransform = (
  input: SuperImgTransformInput,
) => SuperImgTransformOutput | Promise<SuperImgTransformOutput>;

/** Adds contextual SuperImg input and output types while preserving the function unchanged. */
export function defineTransform<const T extends SuperImgTransform>(transform: T): T {
  return transform;
}

export type SuperImgStepInput<State extends PluginJson = PluginJson, Event extends PluginJson = PluginJson> = PluginJsonObject & {
  readonly scopeKey: string;
  /** Committed state for this scope; `null` before the first commit. */
  readonly state: State | null;
  readonly event: Event;
  readonly data?: PluginJson;
};

export type SuperImgStepOutput<State extends PluginJson = PluginJson> = PluginJsonObject & {
  /** Next state. The host commits it under the scope lock together with these asks. */
  readonly state: State;
  readonly findings?: PluginJson[];
  readonly asks?: SuperImgPluginAsk[];
};

export type SuperImgStep<State extends PluginJson = PluginJson, Event extends PluginJson = PluginJson> = (
  input: SuperImgStepInput<State, Event>,
) => SuperImgStepOutput<State> | Promise<SuperImgStepOutput<State>>;

/** Types a stateful `step` export; the function is returned unchanged. */
export function defineStep<State extends PluginJson = PluginJson, Event extends PluginJson = PluginJson>(
  step: SuperImgStep<State, Event>,
): SuperImgStep<State, Event> {
  return step;
}
