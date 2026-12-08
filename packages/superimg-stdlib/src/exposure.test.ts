import { describe, expect, it } from "vitest";
import { exposure, onN } from "./exposure.js";

describe("onN", () => {
  it("holds on ones, twos and threes, including before frame zero", () => {
    expect([1, 2, 3].map((n) => onN(7, n))).toEqual([7, 6, 6]);
    expect(onN(-1, 3)).toBe(-3);
    expect(onN(5.9, 3)).toBe(3);
  });

  it("preserves held frame timestamps across the seconds round trip", () => {
    expect(onN.seconds(7 / 24, 3, 24)).toBe(6 / 24);
    for (let frame = -60; frame <= 60; frame += 3) {
      expect(onN.seconds(frame / 29.97, 3, 29.97)).toBe(frame / 29.97);
    }
    expect(onN.seconds(6 / 24 - Number.EPSILON, 3, 24)).toBe(3 / 24);
  });

  it("rejects invalid cadence and frame rate", () => {
    expect(() => onN(2, 0)).toThrow(RangeError);
    expect(() => onN(2, 1.5)).toThrow(RangeError);
    expect(() => onN.seconds(1, 2, Infinity)).toThrow(RangeError);
  });
});

describe("exposure", () => {
  it("reads held drawing keys and clamps outside the sheet", () => {
    const sheet = exposure("AAAABBCC");
    expect(sheet).toMatchObject({ total: 8, drawings: 3, keys: ["A", "B", "C"] });
    expect(sheet.at(-1)).toEqual({ key: "A", index: 0, frameInDrawing: 0 });
    expect(sheet.at(3.9)).toEqual({ key: "A", index: 0, frameInDrawing: 3 });
    expect(sheet.at(4)).toEqual({ key: "B", index: 1, frameInDrawing: 0 });
    expect(sheet.at(8)).toEqual({ key: "C", index: 2, frameInDrawing: 1 });
  });

  it("loops forwards and backwards", () => {
    const sheet = exposure("AAAB", { loop: true });
    expect(sheet.at(5)).toEqual(sheet.at(1));
    expect(sheet.at(-1)).toEqual(sheet.at(3));
    expect(sheet.at(-4)).toEqual(sheet.at(0));
  });

  it("preserves tuple boundaries and returns independent sparse dope-sheet data", () => {
    const sheet = exposure([["open", 2], ["open", 3], ["closed", 1], ["open", 1]]);
    expect(sheet.at(2)).toEqual({ key: "open", index: 1, frameInDrawing: 0 });
    const data = {
      total: 7,
      rows: [
        { key: "open", cells: [
          { index: 0, startFrame: 0, frames: 2 },
          { index: 1, startFrame: 2, frames: 3 },
          { index: 3, startFrame: 6, frames: 1 },
        ] },
        { key: "closed", cells: [{ index: 2, startFrame: 5, frames: 1 }] },
      ],
    };
    const first = sheet.toDopeSheet();
    expect(JSON.parse(JSON.stringify(first))).toEqual(data);
    first.rows[0]!.cells[0]!.frames = 999;
    expect(sheet.toDopeSheet()).toEqual(data);
  });

  it("rejects empty sheets, invalid holds and invalid frames", () => {
    expect(() => exposure("")).toThrow(RangeError);
    expect(() => exposure([["A", 0]])).toThrow(RangeError);
    expect(() => exposure([["A", Number.MAX_SAFE_INTEGER], ["B", 1]])).toThrow(RangeError);
    expect(() => exposure("A").at(NaN)).toThrow(RangeError);
  });
});
