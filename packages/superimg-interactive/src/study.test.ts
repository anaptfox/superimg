import { describe, expect, it, vi } from "vitest";
import { Text } from "@superimg/stdlib/tree";
import { lowerInteractiveDefinition, study, type StudyInput, type StudyTrial } from "./define.js";

const trials = ["A", "B", "C", "D", "E", "F"].map((id, index) => ({
  id, label: `Private condition ${id}`, stimulus: index,
}));
const defaults = {
  id: "weight",
  ask: { prompt: "How heavy?", scale: { min: 1, max: 5 } },
  trials,
  render: (_ctx, value) => Text({ size: 24 }, String(value)),
} satisfies StudyInput<number>;

describe("study", () => {
  it("uses stable seeded participant order and preserves the authored order by default", () => {
    const definition = study({ ...defaults, shuffle: "pilot" });
    const order = definition.createSession("p1").results().trialOrder;
    expect(order).toEqual(definition.createSession("p1").results().trialOrder);
    expect(order).not.toEqual(definition.createSession("p2").results().trialOrder);
    expect(order).not.toEqual(study({ ...defaults, shuffle: "retest" }).createSession("p1").results().trialOrder);
    expect([...order].sort()).toEqual(trials.map(({ id }) => id));
    expect(study(defaults).createSession("p1").results().trialOrder).toEqual(trials.map(({ id }) => id));
    expect(study({ ...defaults, shuffle: true }).createSession("p1").results())
      .toEqual(study({ ...defaults, shuffle: 0 }).createSession("p1").results());
  });

  it("keeps trial labels and ids out of blind data and renders the reveal only after admission", () => {
    const render = vi.fn(defaults.render);
    const reveal = vi.fn((trial: StudyTrial<number>) => trial.label ?? trial.id);
    const definition = study({ ...defaults, render, reveal });
    const session = definition.createSession("p1");
    const runtime = lowerInteractiveDefinition(definition);
    const ctx = { data: session.data, sceneId: "study", timeline: { frame: 0 }, width: 320, height: 180 } as Parameters<typeof runtime.render>[0];
    runtime.render(ctx);
    expect(render).toHaveBeenCalledOnce();
    expect(render.mock.calls[0]?.[0].data).toEqual({
      view: { phase: "stimulus", trialNumber: 1, totalTrials: 6, stimulus: 0 },
    });
    const question = session.showQuestion();
    expect(question.view).toEqual({
      phase: "question", trialNumber: 1, totalTrials: 6, ask: defaults.ask,
    });
    expect(session.results().responses).toHaveLength(0);
    expect(() => session.answer(2)).toThrow(/timer/);
    session.startResponseTimer();
    expect(() => session.answer(6)).toThrow(/scale/);
    expect(reveal).not.toHaveBeenCalled();
    expect(session.answer(2).view).toMatchObject({ phase: "reveal", label: "Private condition A" });
    expect(reveal).toHaveBeenCalledOnce();
    expect(() => session.answer(2)).toThrow(/phase/);
    expect(session.next().view).toMatchObject({ phase: "stimulus", trialNumber: 2 });
    expect(study({ ...defaults, blind: false }).createSession("p1").data.view)
      .toMatchObject({ label: "Private condition A" });
  });

  it("exports order and responses on the final screen with isolated participant clocks", () => {
    let time = 0;
    const definition = study({ ...defaults, trials: trials.slice(0, 2) });
    const session = definition.createSession("participant", { now: () => time });
    session.showQuestion();
    time = 100;
    session.startResponseTimer();
    time = 120;
    session.startResponseTimer();
    time = 175;
    expect(session.answer(1).view).toMatchObject({ phase: "stimulus", trialNumber: 2 });
    session.showQuestion();
    time = 200;
    session.startResponseTimer();
    time = 280;
    expect(session.answer(5).view).toEqual({ phase: "complete", totalTrials: 2 });
    expect(JSON.parse(session.exportResults("json"))).toEqual({
      studyId: "weight", participantId: "participant", trialOrder: ["A", "B"], complete: true,
      responses: [
        { trialId: "A", trialNumber: 1, answer: 1, responseTimeMs: 75 },
        { trialId: "B", trialNumber: 2, answer: 5, responseTimeMs: 80 },
      ],
    });
    expect(definition.createSession("participant").results().responses).toEqual([]);
  });

  it("quotes commas, quotes, and line breaks in the CSV, including partial results", () => {
    const answer = 'Heavy, "very"\nheavy';
    const definition = study({
      ...defaults,
      id: "weight, pilot",
      trials: [{ id: "a\rb", stimulus: 1 }, { id: "control", stimulus: 2 }],
      ask: { prompt: "How heavy?", choices: [answer, "Light"] },
    });
    const session = definition.createSession('participant "1"', { now: () => 50 });
    session.showQuestion();
    session.startResponseTimer();
    session.answer(answer);
    expect(session.exportResults("csv")).toBe(
      'studyId,participantId,trialNumber,trialId,answer,responseTimeMs,complete\r\n' +
      '"weight, pilot","participant ""1""",1,"a\rb","Heavy, ""very""\nheavy",0,false\r\n' +
      '"weight, pilot","participant ""1""",2,control,,,false\r\n',
    );
  });

  it("shows the final reveal before the completion screen", () => {
    const definition = study({ ...defaults, trials: trials.slice(0, 1), reveal: () => "Condition A" });
    const session = definition.createSession("p1");
    session.showQuestion();
    session.startResponseTimer();
    expect(session.answer(3).view.phase).toBe("reveal");
    expect(session.results().responses).toHaveLength(1);
    expect(session.next().view.phase).toBe("complete");
  });
});
