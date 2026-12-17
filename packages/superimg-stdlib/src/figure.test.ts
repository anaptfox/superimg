import { describe, expect, it } from "vitest";
import { figure, joint, transformPoint, type Joint } from "./figure.js";

describe("joint and transformPoint", () => {
  it("transforms child joint with scale, rotation, and translation", () => {
    const root: Joint = { x: 9, y: 3, scale: 2, angle: Math.PI / 2 };
    const child = joint(root, 5, 4, 0.25, 0.5);

    expect(child.x).toBeCloseTo(1, 12);
    expect(child.y).toBeCloseTo(13, 12);
    expect(child.angle).toBeCloseTo(Math.PI / 2 + 0.25, 12);
    expect(child.scale).toBeCloseTo(1, 12);
  });

  it("defaults angle to 0 and scale to 1", () => {
    const root: Joint = { x: 10, y: 20, angle: 0, scale: 1 };
    const child = joint(root, 3, -4);
    expect(child).toEqual({ x: 13, y: 16, angle: 0, scale: 1 });
  });

  it("transformPoint maps local coordinates into world space", () => {
    const j: Joint = { x: 9, y: 3, scale: 2, angle: Math.PI / 2 };
    const pt = transformPoint(j, 5, 4);
    expect(pt.x).toBeCloseTo(1, 12);
    expect(pt.y).toBeCloseTo(13, 12);

    // Matches joint() position
    const j2 = joint(j, 5, 4);
    expect(pt.x).toBeCloseTo(j2.x, 12);
    expect(pt.y).toBeCloseTo(j2.y, 12);
  });
});

describe("figure", () => {
  it("poses hierarchical joints in topological order regardless of declaration order", () => {
    // Declare child before parent to verify topological sorting
    const arm = figure({
      joints: {
        hand: { parent: "forearm", x: 10, y: 0 },
        forearm: { parent: "upperArm", x: 20, y: 0 },
        upperArm: { x: 5, y: 0 },
      },
    });

    expect(arm.joints).toEqual(["upperArm", "forearm", "hand"]);

    const root: Joint = { x: 100, y: 50, angle: 0, scale: 1 };
    const rest = arm.pose(root);
    expect(rest.upperArm).toEqual({ x: 105, y: 50, angle: 0, scale: 1 });
    expect(rest.forearm).toEqual({ x: 125, y: 50, angle: 0, scale: 1 });
    expect(rest.hand).toEqual({ x: 135, y: 50, angle: 0, scale: 1 });

    // Bend upperArm by +90 deg and forearm by -90 deg
    const posed = arm.pose(
      root,
      { upperArm: Math.PI / 2, forearm: -Math.PI / 2 },
      { forearm: 2 },
    );
    expect(posed.upperArm.x).toBeCloseTo(105, 12);
    expect(posed.upperArm.y).toBeCloseTo(50, 12);
    expect(posed.upperArm.angle).toBeCloseTo(Math.PI / 2, 12);

    // forearm is 20 units along +Y from upperArm because upperArm rotated +90 deg
    expect(posed.forearm.x).toBeCloseTo(105, 12);
    expect(posed.forearm.y).toBeCloseTo(70, 12);
    expect(posed.forearm.angle).toBeCloseTo(0, 12);
    expect(posed.forearm.scale).toBeCloseTo(2, 12);

    // hand is 10 units * forearm.scale(2) along +X from forearm (angle = 0)
    expect(posed.hand.x).toBeCloseTo(125, 12);
    expect(posed.hand.y).toBeCloseTo(70, 12);
    expect(posed.hand.scale).toBeCloseTo(2, 12);
  });

  it("preserves rest angles and scales when posing with overrides", () => {
    const rig = figure({
      joints: {
        base: { x: 0, y: 0, angle: Math.PI / 4, scale: 2 },
        tip: { parent: "base", x: 10, y: 0, angle: Math.PI / 4, scale: 0.5 },
      },
    });

    const root: Joint = { x: 0, y: 0, angle: 0, scale: 1 };
    const posed = rig.pose(root, { base: Math.PI / 4 }, { tip: 3 });

    // base angle = pi/4 + pi/4 = pi/2, scale = 2
    expect(posed.base.angle).toBeCloseTo(Math.PI / 2, 12);
    expect(posed.base.scale).toBeCloseTo(2, 12);
    // tip sits at (0, 20), angle = pi/2 + pi/4, scale = 2 * 0.5 * 3 = 3
    expect(posed.tip.x).toBeCloseTo(0, 12);
    expect(posed.tip.y).toBeCloseTo(20, 12);
    expect(posed.tip.angle).toBeCloseTo((3 * Math.PI) / 4, 12);
    expect(posed.tip.scale).toBeCloseTo(3, 12);
  });

  it("creates scaled and proportioned instances without mutating the source figure", () => {
    const whale = figure({
      joints: {
        body: { x: 0, y: 0 },
        tail: { parent: "body", x: 80, y: 10 },
        fluke: { parent: "tail", x: 20, y: 0 },
      },
    });

    const calf = whale.instance({
      scale: 0.5,
      proportions: {
        tail: 0.75,
        fluke: { x: 1.5, scale: 1.2 },
      },
    });

    const root: Joint = { x: 10, y: 20, angle: 0, scale: 1 };

    // Original figure unaffected
    const adultPose = whale.pose(root);
    expect(adultPose.tail.x).toBe(90);
    expect(adultPose.tail.y).toBe(30);
    expect(adultPose.fluke.x).toBe(110);
    expect(adultPose.fluke.scale).toBe(1);

    // Calf: root scale 0.5; tail local (60, 7.5) * 0.5 = (30, 3.75) -> (40, 23.75)
    // fluke local (30, 0) * 0.5 = (15, 0) -> (55, 23.75), scale = 0.5 * 1.2 = 0.6
    const calfPose = calf.pose(root);
    expect(calfPose.body.scale).toBeCloseTo(0.5, 12);
    expect(calfPose.tail.x).toBeCloseTo(40, 12);
    expect(calfPose.tail.y).toBeCloseTo(23.75, 12);
    expect(calfPose.fluke.x).toBeCloseTo(55, 12);
    expect(calfPose.fluke.y).toBeCloseTo(23.75, 12);
    expect(calfPose.fluke.scale).toBeCloseTo(0.6, 12);

    // Chained instance composes multiplicatively
    const tiny = calf.instance({ scale: 0.5 });
    const tinyPose = tiny.pose(root);
    expect(tinyPose.body.scale).toBeCloseTo(0.25, 12);
    expect(tinyPose.tail.x).toBeCloseTo(25, 12); // 10 + 60 * 0.25
  });

  it("detects unknown parents, cycles, and invalid numbers", () => {
    expect(() =>
      figure({
        joints: {
          a: { parent: "missing" as never, x: 0, y: 0 },
        },
      }),
    ).toThrow(RangeError);

    expect(() =>
      figure({
        joints: {
          a: { parent: "a", x: 0, y: 0 },
        },
      }),
    ).toThrow(RangeError);

    expect(() =>
      figure({
        joints: {
          a: { parent: "b", x: 0, y: 0 },
          b: { parent: "a", x: 0, y: 0 },
        },
      }),
    ).toThrow(RangeError);

    expect(() =>
      figure({
        joints: {
          a: { x: Number.NaN, y: 0 },
        },
      }),
    ).toThrow(RangeError);

    const simple = figure({ joints: { a: { x: 1, y: 2 } } });
    expect(() => simple.instance({ scale: Number.POSITIVE_INFINITY })).toThrow(
      RangeError,
    );
    expect(() =>
      simple.instance({ proportions: { nope: 1 } as never }),
    ).toThrow(RangeError);
  });
});
