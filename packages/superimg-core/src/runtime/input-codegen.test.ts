import { describe, expect, it } from "vitest";
import { defineInputs, input, video, resolveInputValues, validateInputValues } from "@superimg/types";
import { Frame, Text } from "@superimg/stdlib/tree";
import { generateInputBindings } from "./input-codegen.js";

describe("typed ViewModel inputs & multi-language binding codegen", () => {
  const shotInputs = defineInputs({
    cameraZoom: input.number(1.0, { min: 0.5, max: 2.5, step: 0.1, label: "Camera Zoom" }),
    mood: input.enum(["calm", "tense", "warm"] as const, "warm"),
    accent: input.color("#f59e0b"),
    showGrid: input.boolean(false),
    title: input.string("Window Seat"),
    puff: input.trigger({ label: "Trigger Puff" }),
  });

  it("populates media sample defaults, clamps numbers, and validates enum/types", () => {
    const media = video({
      duration: "2s",
      fps: 30,
      inputs: shotInputs,
      render: (ctx) => Frame({ width: ctx.width, height: ctx.height }, Text(String(ctx.data.title))),
    });

    expect(media.inputs).toBeDefined();
    expect(media.sample).toEqual({
      cameraZoom: 1.0,
      mood: "warm",
      accent: "#f59e0b",
      showGrid: false,
      title: "Window Seat",
      puff: 0,
    });

    const resolved = resolveInputValues(shotInputs, { cameraZoom: 99, mood: "tense", puff: 2 });
    expect(resolved.cameraZoom).toBe(2.5);
    expect(resolved.mood).toBe("tense");
    expect(resolved.puff).toBe(2);

    const invalid = validateInputValues(shotInputs, { cameraZoom: 99, mood: "angry" });
    expect(invalid.ok).toBe(false);
    expect(invalid.issues.map((i) => i.code)).toEqual(["OUT_OF_RANGE", "INVALID_ENUM"]);
  });

  it("generates TypeScript, Swift, and Kotlin bindings from a MediaDefinition or schema", () => {
    const ts = generateInputBindings(shotInputs, { lang: "ts", name: "WindowSeat" });
    expect(ts).toContain('export type WindowSeatMood = "calm" | "tense" | "warm";');
    expect(ts).toContain("export interface WindowSeatInputs");
    expect(ts).toContain('export type WindowSeatTrigger = "puff";');
    expect(ts).toContain("export const WINDOW_SEAT_INPUT_DEFAULTS: WindowSeatInputs");

    const swift = generateInputBindings(shotInputs, { lang: "swift", name: "WindowSeat" });
    expect(swift).toContain("public struct WindowSeatInputs: Codable, Equatable, Sendable");
    expect(swift).toContain('case warm = "warm"');
    expect(swift).toContain('case puff = "puff"');
    expect(swift).toContain("cameraZoom: Double = 1");

    const kotlin = generateInputBindings(shotInputs, {
      lang: "kotlin",
      name: "WindowSeat",
      packageName: "dev.fireside.story",
    });
    expect(kotlin).toContain("package dev.fireside.story");
    expect(kotlin).toContain("public enum class WindowSeatMood");
    expect(kotlin).toContain("public data class WindowSeatInputs(");
    expect(kotlin).toContain('val mood: WindowSeatMood = WindowSeatMood.WARM');
  });
});

it("allocates unique binding symbols and uses the original value for serialization and defaults", () => {
  const inputs = defineInputs({
    mood: input.enum(["on-air", "on air", "class", "🎥", "2", "💙"], "on air"),
    mood_type: input.enum(["a", "b"]),
    moodType: input.enum(["a", "b"]),
    class: input.string("$name\f"),
  });
  const swift = generateInputBindings(inputs, { lang: "swift" });
  expect(swift).toContain('case onAir_2 = "on air"');
  expect(swift).toContain("mood: Mood = .onAir_2");
  expect(swift).toContain("public enum MoodType_2:");
  expect(swift).toContain('case class_2 = "class"');
  expect(swift).toContain('case unknown_2 = "💙"');
  const kotlin = generateInputBindings(inputs, { lang: "kotlin" });
  expect(kotlin).toContain('@SerialName("on air")\n    ON_AIR_2,');
  expect(kotlin).toContain("mood: MediaMood = MediaMood.ON_AIR_2");
  expect(kotlin).toContain("VALUE_2,");
  expect(kotlin).toContain('val `class`: String = "\\$name\\u000c"');
  const ts = generateInputBindings(inputs, { lang: "ts" });
  expect(ts).toContain("export type MediaMoodType_2 =");
  expect(ts).toContain("readonly moodType: MediaMoodType_2;");
});

it("rejects native field names that cannot be represented", () => {
  const bad = defineInputs({ _: input.number(0) });
  for (const lang of ["swift", "kotlin"] as const) {
    expect(() => generateInputBindings(bad, { lang })).toThrow(/Rename the input/);
  }
});
