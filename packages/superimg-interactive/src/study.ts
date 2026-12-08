import type { CanvasSize, RenderOutput } from "@superimg/types";
import { Frame, Stack, Text } from "@superimg/stdlib/tree";
import type {
  InteractiveDefinition,
  InteractiveRenderContext,
} from "./contracts.js";
import { defineInteractive } from "./definition.js";

export interface StudyTrial<TStimulus> {
  readonly id: string;
  readonly label?: string;
  /** Clip reference or render variant data, as understood by render(). */
  readonly stimulus: TStimulus;
}

export type StudyQuestion = { readonly prompt: string } & (
  | { readonly choices: readonly string[]; readonly scale?: never }
  | { readonly scale: { readonly min: number; readonly max: number }; readonly choices?: never }
);

export type StudyAnswer = string | number;

type TrialPosition = {
  readonly trialNumber: number;
  readonly totalTrials: number;
  readonly label?: string;
};

/** The data passed to InteractivePlayer or its framework-neutral controller. */
export interface StudyData<TStimulus> {
  readonly view:
    | (TrialPosition & { readonly phase: "stimulus"; readonly stimulus: TStimulus })
    | (TrialPosition & { readonly phase: "question"; readonly ask: StudyQuestion })
    | (TrialPosition & { readonly phase: "reveal"; readonly message: string })
    | { readonly phase: "complete"; readonly totalTrials: number };
}

export interface StudyInput<TStimulus> {
  readonly id: string;
  readonly trials: readonly StudyTrial<TStimulus>[];
  /** Defaults to authored order. True uses a shared seed of zero. */
  readonly shuffle?: boolean | string | number;
  /** Defaults to true. Keep condition labels out of the stimulus payload. */
  readonly blind?: boolean;
  readonly ask: StudyQuestion;
  readonly reveal?: (trial: StudyTrial<TStimulus>, answer: StudyAnswer) => string;
  readonly size?: CanvasSize;
  /** Interactive playback duration shared by all trials. Defaults to 2s. */
  readonly duration?: string;
  readonly render: (ctx: InteractiveRenderContext<StudyData<TStimulus>>, stimulus: TStimulus) => RenderOutput;
}

export interface StudyResponse {
  readonly trialId: string;
  readonly trialNumber: number;
  readonly answer: StudyAnswer;
  readonly responseTimeMs: number;
}

export interface StudyResults {
  readonly studyId: string;
  readonly participantId: string;
  readonly trialOrder: readonly string[];
  readonly complete: boolean;
  readonly responses: readonly StudyResponse[];
}

export interface StudySession<TStimulus> {
  readonly data: StudyData<TStimulus>;
  /** Switch from playback to the question. Present this data before starting the clock. */
  showQuestion(): StudyData<TStimulus>;
  /** Call after the question and response controls are presented. Idempotent. */
  startResponseTimer(): void;
  /** Records one response and returns the reveal, next trial, or final screen. */
  answer(answer: StudyAnswer): StudyData<TStimulus>;
  /** Continue after a reveal. */
  next(): StudyData<TStimulus>;
  results(): StudyResults;
  exportResults(format: "json" | "csv"): string;
}

export interface StudyDefinition<TStimulus> extends InteractiveDefinition<StudyData<TStimulus>> {
  /** One host-owned response record and clock per participant. */
  createSession(participantId: string, options?: { readonly now?: () => number }): StudySession<TStimulus>;
}

export function study<TStimulus>(input: StudyInput<TStimulus>): StudyDefinition<TStimulus> {
  const { id, shuffle, blind = true, reveal, render } = input;
  const trials = input.trials.map((trial) => Object.freeze({ ...trial }));
  if (!id.trim() || trials.length === 0 || trials.some((trial) => !trial.id.trim()) ||
      new Set(trials.map((trial) => trial.id)).size !== trials.length) {
    throw new Error("A study requires an id and at least one trial with a unique, nonempty id");
  }
  const ask = validateQuestion(input.ask);

  function createSession(participantId: string, { now = () => performance.now() } = {}): StudySession<TStimulus> {
    if (!participantId.trim()) throw new Error("A study requires a participant id");
    const order = shuffle === false || shuffle === undefined
      ? trials : shuffledTrials(trials, shuffle === true ? 0 : shuffle, participantId);
    const trialOrder = Object.freeze(order.map((trial) => trial.id));
    const responses: StudyResponse[] = [];
    let index = 0;
    let startedAt: number | undefined;

    const position = (showLabel: boolean): TrialPosition => ({
      trialNumber: index + 1,
      totalTrials: order.length,
      ...(showLabel ? { label: order[index]!.label ?? order[index]!.id } : {}),
    });
    const viewData = (view: StudyData<TStimulus>["view"]): StudyData<TStimulus> =>
      Object.freeze({ view: Object.freeze(view) });
    const stimulusData = () => viewData({
      phase: "stimulus",
      ...position(!blind),
      stimulus: order[index]!.stimulus,
    });
    let data = stimulusData();

    function requirePhase(phase: StudyData<TStimulus>["view"]["phase"]) {
      if (data.view.phase !== phase) throw new Error(`Study is not in the ${phase} phase`);
    }

    function advance() {
      index++;
      return data = index === order.length
        ? viewData({ phase: "complete", totalTrials: order.length })
        : stimulusData();
    }

    function results(): StudyResults {
      return { studyId: id, participantId, trialOrder, complete: data.view.phase === "complete", responses: [...responses] };
    }

    return {
      get data() { return data; },
      showQuestion() {
        requirePhase("stimulus");
        startedAt = undefined;
        return data = viewData({ phase: "question", ...position(!blind), ask });
      },
      startResponseTimer() {
        requirePhase("question");
        startedAt ??= readClock(now);
      },
      answer(answer) {
        requirePhase("question");
        if (startedAt === undefined) throw new Error("Present the question and start the response timer before answering");
        if (!validAnswer(ask, answer)) throw new Error("Answer must be one of the authored choices or an integer on the scale");
        const responseTimeMs = Math.max(0, readClock(now) - startedAt);
        const trial = order[index]!;
        const message = reveal?.(trial, answer);
        responses.push(Object.freeze({ trialId: trial.id, trialNumber: index + 1, answer, responseTimeMs }));
        return message === undefined ? advance() : data = viewData({
          phase: "reveal", ...position(true), message,
        });
      },
      next() {
        requirePhase("reveal");
        return advance();
      },
      results,
      exportResults(format) {
        const snapshot = results();
        return format === "json" ? JSON.stringify(snapshot, null, 2) : resultsCsv(snapshot);
      },
    };
  }

  const definition = defineInteractive<StudyData<TStimulus>>({
    ...(input.size ? { size: input.size } : {}),
    guide: { id, steps: [{ id: "study", label: "Study", scene: {}, duration: input.duration ?? "2s" }] },
    sample: { view: Object.freeze({
      phase: "stimulus",
      trialNumber: 1,
      totalTrials: trials.length,
      ...(!blind ? { label: trials[0]!.label ?? trials[0]!.id } : {}),
      stimulus: trials[0]!.stimulus,
    }) },
    render(ctx) {
      const { view } = ctx.data;
      switch (view.phase) {
        case "stimulus": return render(ctx, view.stimulus);
        case "question": return studyScreen(view.ask.prompt);
        case "reveal": return studyScreen(view.label ?? "Trial", view.message);
        case "complete": return studyScreen("Study complete");
      }
    },
  });
  return Object.freeze({
    ...definition,
    // Keep the stimulus callback visible to runtime capability detection.
    [Symbol.for("superimg.stdlib-capability-source")]: { render },
    createSession,
  });
}

function studyScreen(title: string, detail?: string): RenderOutput {
  return Frame({ width: "fill", height: "fill", fill: "#0b1020" },
    Stack({ width: "fill", height: "fill", align: "center", justify: "center", gap: 16 },
      Text({ size: 32, color: "#f8fafc" }, title),
      ...(detail === undefined ? [] : [Text({ size: 24, color: "#cbd5e1" }, detail)]),
    ),
  );
}

function validateQuestion(question: StudyQuestion): StudyQuestion {
  if (!question.prompt.trim() || Boolean(question.choices) === Boolean(question.scale)) {
    throw new Error("A study question requires a prompt and either choices or a scale");
  }
  if (question.choices) {
    const choices = Object.freeze([...question.choices]);
    if (choices.length < 2 || choices.some((choice) => !choice.trim()) || new Set(choices).size !== choices.length) {
      throw new Error("Study choices must include at least two distinct, nonempty answers");
    }
    return Object.freeze({ prompt: question.prompt, choices });
  }
  const { min, max } = question.scale!;
  if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || min >= max) {
    throw new Error("A study scale requires increasing integer bounds");
  }
  return Object.freeze({ prompt: question.prompt, scale: Object.freeze({ min, max }) });
}

function validAnswer(question: StudyQuestion, answer: StudyAnswer): boolean {
  return question.choices
    ? typeof answer === "string" && question.choices.includes(answer)
    : typeof answer === "number" && Number.isSafeInteger(answer) &&
      answer >= question.scale.min && answer <= question.scale.max;
}

function readClock(now: () => number): number {
  const value = now();
  if (!Number.isFinite(value)) throw new Error("Study clock must return finite milliseconds");
  return value;
}

/** FNV-1a seed and Mulberry32-driven Fisher–Yates, with stable JS integer arithmetic. */
function shuffledTrials<T>(trials: readonly T[], seed: string | number, participantId: string): T[] {
  let state = 2166136261;
  const key = JSON.stringify([seed, participantId]);
  for (let index = 0; index < key.length; index++) {
    state = Math.imul(state ^ key.charCodeAt(index), 16777619);
  }
  const order = [...trials];
  for (let index = order.length - 1; index > 0; index--) {
    state = (state + 0x6d2b79f5) | 0;
    let random = Math.imul(state ^ (state >>> 15), state | 1);
    random ^= random + Math.imul(random ^ (random >>> 7), random | 61);
    const fraction = ((random ^ (random >>> 14)) >>> 0) / 4294967296;
    const swap = Math.floor(fraction * (index + 1));
    [order[index], order[swap]] = [order[swap]!, order[index]!];
  }
  return order;
}

function resultsCsv(results: StudyResults): string {
  const rows: (string | number | boolean)[][] = [
    ["studyId", "participantId", "trialNumber", "trialId", "answer", "responseTimeMs", "complete"],
    ...results.trialOrder.map((trialId, index) => {
      const response = results.responses[index];
      return [results.studyId, results.participantId, index + 1, trialId,
        response?.answer ?? "", response?.responseTimeMs ?? "", results.complete];
    }),
  ];
  return rows.map((row) => row.map((value) => {
    const cell = String(value);
    return /[",\r\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell;
  }).join(",")).join("\r\n") + "\r\n";
}
