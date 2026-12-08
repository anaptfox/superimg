import { describe, expect, it } from "vitest";
import * as root from "../index.js";
import * as composeEntry from "../index.compose.js";
import * as arrangeEntry from "../index.arrange.js";
import * as codeEntry from "../index.code.js";

const AUTHORING_VALUES = [
  "Frame",
  "Stack",
  "Text",
  "inkFor",
  "Safe",
  "Vector",
  "vector",
  "Spacer",
  "Fill",
  "Image",
  "Video",
  "Plate",
  "Html",
  "isMediaElement",
] as const;

const TRIMMED_ROOT_VALUES = [
  "lower",
  "walkMediaTree",
  "compose",
  "Code",
  "arrange",
  "sequence",
  "time",
  "MEDIA_ELEMENT",
  "TemplateCompilationError",
  "ValidationError",
  "RenderError",
] as const;

describe("authoring surface parity", () => {
  for (const name of AUTHORING_VALUES) {
    it(`exports ${name} from the neutral root`, () => {
      expect(root[name]).toBeDefined();
    });
  }

  it("does not export trimmed runtime, error, or split subpath symbols", () => {
    for (const name of TRIMMED_ROOT_VALUES) {
      expect(name in root).toBe(false);
    }
  });

  it("exports compose, arrange, and code from their dedicated subpaths", () => {
    expect(composeEntry.sequence).toBeTypeOf("function");
    expect(composeEntry.time).toBeTypeOf("function");
    expect(arrangeEntry.arrange).toBeTypeOf("object");
    expect(codeEntry.Code).toBeTypeOf("function");
  });

  it("does not retain shallow pattern primitives", () => {
    for (const name of ["Card", "LowerThird", "Caption"] as const) {
      expect(name in root).toBe(false);
    }
  });

  it("exports authoring helpers on the root", () => {
    for (const name of ["video", "image", "svg", "ogImage", "define", "collection", "listCollectionEntries", "planNarration", "inkFor"] as const) {
      expect(root[name]).toBeTypeOf("function");
    }
  });

  it("keeps defineInteractive and createDirector off the root", () => {
    expect("defineInteractive" in root).toBe(false);
    expect("createDirector" in root).toBe(false);
  });
});
