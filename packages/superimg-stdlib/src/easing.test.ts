import { describe, it, expect } from 'vitest';
import {
  clamp01,
  linear,
  easeInQuad,
  easeOutQuad,
  easeInOutQuad,
  easeInSine,
  easeOutSine,
  easeInOutSine,
  easeInCubic,
  easeOutCubic,
  easeInOutCubic,
  easeInQuart,
  easeOutQuart,
  easeInOutQuart,
  easeInQuint,
  easeOutQuint,
  easeInOutQuint,
  easeInExpo,
  easeOutExpo,
  easeInOutExpo,
  easeInCirc,
  easeOutCirc,
  easeInOutCirc,
  easeInBack,
  easeOutBack,
  easeInOutBack,
  easeInElastic,
  easeOutElastic,
  easeInOutElastic,
  easeInBounce,
  easeOutBounce,
  easeInOutBounce,
  cubicBezier,
  easeOutUi,
  easeInOutUi,
  easeDrawer,
  easeMaterial,
  EASING_NAMES,
} from './easing';

describe('clamp01', () => {
  it('clamps to [0, 1]', () => {
    expect(clamp01(-1)).toBe(0);
    expect(clamp01(0)).toBe(0);
    expect(clamp01(0.5)).toBe(0.5);
    expect(clamp01(1)).toBe(1);
    expect(clamp01(2)).toBe(1);
  });
});

describe('linear', () => {
  it('returns input value', () => {
    expect(linear(0)).toBe(0);
    expect(linear(0.5)).toBe(0.5);
    expect(linear(1)).toBe(1);
  });
});

// Quad family
describe('easeInQuad', () => {
  it('starts at 0', () => expect(easeInQuad(0)).toBe(0));
  it('ends at 1', () => expect(easeInQuad(1)).toBe(1));
  it('accelerates (t² curve)', () => expect(easeInQuad(0.5)).toBe(0.25));
});

describe('easeOutQuad', () => {
  it('starts at 0', () => expect(easeOutQuad(0)).toBe(0));
  it('ends at 1', () => expect(easeOutQuad(1)).toBe(1));
  it('decelerates', () => expect(easeOutQuad(0.5)).toBe(0.75));
});

describe('easeInOutQuad', () => {
  it('starts at 0', () => expect(easeInOutQuad(0)).toBe(0));
  it('ends at 1', () => expect(easeInOutQuad(1)).toBe(1));
  it('is symmetric', () => {
    expect(Math.abs(easeInOutQuad(0.25) + easeInOutQuad(0.75) - 1)).toBeLessThan(0.01);
  });
});

// Sine family
describe('easeInSine', () => {
  it('starts at 0', () => expect(easeInSine(0)).toBe(0));
  it('ends at 1', () => expect(easeInSine(1)).toBeCloseTo(1));
  it('accelerates gently', () => expect(easeInSine(0.5)).toBeLessThan(0.5));
});

describe('easeOutSine', () => {
  it('starts at 0', () => expect(easeOutSine(0)).toBe(0));
  it('ends at 1', () => expect(easeOutSine(1)).toBeCloseTo(1));
  it('decelerates gently', () => expect(easeOutSine(0.5)).toBeGreaterThan(0.5));
});

describe('easeInOutSine', () => {
  it('starts at 0', () => expect(easeInOutSine(0)).toBeCloseTo(0));
  it('ends at 1', () => expect(easeInOutSine(1)).toBeCloseTo(1));
  it('is symmetric', () => {
    expect(Math.abs(easeInOutSine(0.25) + easeInOutSine(0.75) - 1)).toBeLessThan(0.01);
  });
});

describe('easeInCubic', () => {
  it('starts at 0', () => {
    expect(easeInCubic(0)).toBe(0);
  });

  it('ends at 1', () => {
    expect(easeInCubic(1)).toBe(1);
  });

  it('accelerates', () => {
    expect(easeInCubic(0.5)).toBeLessThan(0.5);
  });
});

describe('easeOutCubic', () => {
  it('starts at 0', () => {
    expect(easeOutCubic(0)).toBe(0);
  });

  it('ends at 1', () => {
    expect(easeOutCubic(1)).toBe(1);
  });

  it('decelerates', () => {
    expect(easeOutCubic(0.5)).toBeGreaterThan(0.5);
  });
});

describe('easeInOutCubic', () => {
  it('starts at 0', () => {
    expect(easeInOutCubic(0)).toBe(0);
  });

  it('ends at 1', () => {
    expect(easeInOutCubic(1)).toBe(1);
  });

  it('is symmetric', () => {
    const a = easeInOutCubic(0.25);
    const b = easeInOutCubic(0.75);
    expect(Math.abs(a + b - 1)).toBeLessThan(0.01);
  });
});

// Quint family
describe('easeInQuint', () => {
  it('starts at 0', () => expect(easeInQuint(0)).toBe(0));
  it('ends at 1', () => expect(easeInQuint(1)).toBe(1));
  it('accelerates (t⁵ curve)', () => expect(easeInQuint(0.5)).toBe(0.03125));
});

describe('easeOutQuint', () => {
  it('starts at 0', () => expect(easeOutQuint(0)).toBe(0));
  it('ends at 1', () => expect(easeOutQuint(1)).toBe(1));
  it('decelerates', () => expect(easeOutQuint(0.5)).toBe(0.96875));
});

describe('easeInOutQuint', () => {
  it('starts at 0', () => expect(easeInOutQuint(0)).toBe(0));
  it('ends at 1', () => expect(easeInOutQuint(1)).toBe(1));
  it('is symmetric', () => {
    expect(Math.abs(easeInOutQuint(0.25) + easeInOutQuint(0.75) - 1)).toBeLessThan(0.01);
  });
});

// Circ family
describe('easeInCirc', () => {
  it('starts at 0', () => expect(easeInCirc(0)).toBe(0));
  it('ends at 1', () => expect(easeInCirc(1)).toBe(1));
  it('accelerates (circular curve)', () => expect(easeInCirc(0.5)).toBeLessThan(0.2));
});

describe('easeOutCirc', () => {
  it('starts at 0', () => expect(easeOutCirc(0)).toBe(0));
  it('ends at 1', () => expect(easeOutCirc(1)).toBe(1));
  it('decelerates', () => expect(easeOutCirc(0.5)).toBeGreaterThan(0.8));
});

describe('easeInOutCirc', () => {
  it('starts at 0', () => expect(easeInOutCirc(0)).toBe(0));
  it('ends at 1', () => expect(easeInOutCirc(1)).toBe(1));
  it('is symmetric', () => {
    expect(Math.abs(easeInOutCirc(0.25) + easeInOutCirc(0.75) - 1)).toBeLessThan(0.01);
  });
});

describe('easeOutBack', () => {
  it('overshoots at end', () => {
    const value = easeOutBack(0.8);
    expect(value).toBeGreaterThan(0.8);
  });

  it('ends at 1', () => {
    expect(easeOutBack(1)).toBe(1);
  });
});

describe('easeOutElastic', () => {
  it('oscillates', () => {
    const values = [0.1, 0.2, 0.3, 0.4, 0.5].map(easeOutElastic);
    // Should have some variation due to oscillation
    expect(new Set(values.map(v => v.toFixed(2))).size).toBeGreaterThan(1);
  });

  it('ends at 1', () => {
    expect(easeOutElastic(1)).toBe(1);
  });
});

describe('easeOutBounce', () => {
  it('bounces', () => {
    const values = [0.5, 0.6, 0.7, 0.8, 0.9].map(easeOutBounce);
    // Should have variation due to bouncing
    expect(new Set(values.map(v => v.toFixed(2))).size).toBeGreaterThan(1);
  });

  it('ends at 1', () => {
    expect(easeOutBounce(1)).toBe(1);
  });
});

describe('easing out-of-range inputs', () => {
  const easings = [
    linear,
    easeInQuad,
    easeOutQuad,
    easeInOutQuad,
    easeInSine,
    easeOutSine,
    easeInOutSine,
    easeInCubic,
    easeOutCubic,
    easeInOutCubic,
    easeInQuart,
    easeOutQuart,
    easeInOutQuart,
    easeInQuint,
    easeOutQuint,
    easeInOutQuint,
    easeInExpo,
    easeOutExpo,
    easeInOutExpo,
    easeInCirc,
    easeOutCirc,
    easeInOutCirc,
    easeInBack,
    easeOutBack,
    easeInOutBack,
    easeInElastic,
    easeOutElastic,
    easeInOutElastic,
    easeInBounce,
    easeOutBounce,
    easeInOutBounce,
    easeOutUi,
    easeInOutUi,
    easeDrawer,
    easeMaterial,
  ];

  it('returns 0 for t < 0', () => {
    for (const fn of easings) {
      expect(fn(-1)).toBeCloseTo(0, 10);
      expect(fn(-0.5)).toBeCloseTo(0, 10);
    }
  });

  it('returns 1 for t > 1', () => {
    for (const fn of easings) {
      expect(fn(1.5)).toBeCloseTo(1, 10);
      expect(fn(2)).toBeCloseTo(1, 10);
    }
  });

  it('output stays finite for all t in [0, 1]', () => {
    for (const fn of easings) {
      for (let i = 0; i <= 100; i++) {
        const t = i / 100;
        const v = fn(t);
        expect(Number.isFinite(v)).toBe(true);
      }
    }
  });

  it('non-overshoot curves stay in [0, 1] for t in [0, 1]', () => {
    const nonOvershoot = [
      linear,
      easeInQuad,
      easeOutQuad,
      easeInOutQuad,
      easeInSine,
      easeOutSine,
      easeInOutSine,
      easeInCubic,
      easeOutCubic,
      easeInOutCubic,
      easeInQuart,
      easeOutQuart,
      easeInOutQuart,
      easeInQuint,
      easeOutQuint,
      easeInOutQuint,
      easeInExpo,
      easeOutExpo,
      easeInOutExpo,
      easeInCirc,
      easeOutCirc,
      easeInOutCirc,
      easeOutUi,
      easeInOutUi,
      easeDrawer,
      easeMaterial,
    ];
    for (const fn of nonOvershoot) {
      for (let i = 0; i <= 100; i++) {
        const t = i / 100;
        const v = fn(t);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('cubicBezier', () => {
  it('is exact at 0 and 1 and clamps out-of-range inputs', () => {
    const curve = cubicBezier(0.23, 1, 0.32, 1);
    expect(curve(0)).toBe(0);
    expect(curve(1)).toBe(1);
    expect(curve(-0.5)).toBe(0);
    expect(curve(1.5)).toBe(1);
  });

  it('matches linear when control points lie on diagonal', () => {
    const lin = cubicBezier(0.25, 0.25, 0.75, 0.75);
    for (const t of [0, 0.1, 0.35, 0.5, 0.85, 1]) {
      expect(lin(t)).toBeCloseTo(t, 6);
    }
  });

  it('matches analytical midpoint for symmetric cubic-bezier(0.42, 0, 0.58, 1)', () => {
    const ease = cubicBezier(0.42, 0, 0.58, 1);
    expect(ease(0.5)).toBeCloseTo(0.5, 5);
    expect(ease(0.25) + ease(0.75)).toBeCloseTo(1, 4);
  });

  it('handles steep zero-slope endpoints via bisection fallback', () => {
    const steepStart = cubicBezier(0, 0, 0, 1);
    const steepBoth = cubicBezier(1, 0, 0, 1);
    const flatBoth = cubicBezier(0, 1, 1, 0);
    for (const fn of [steepStart, steepBoth, flatBoth]) {
      expect(fn(0)).toBe(0);
      expect(fn(1)).toBe(1);
      expect(fn(0.2)).toBeGreaterThanOrEqual(0);
      expect(fn(0.8)).toBeLessThanOrEqual(1);
      expect(Number.isFinite(fn(0.5))).toBe(true);
    }
  });

  it('allows overshoot when y1 or y2 exceed [0, 1]', () => {
    const overshoot = cubicBezier(0.34, 1.56, 0.64, 1);
    expect(overshoot(0.6)).toBeGreaterThan(1);
    expect(overshoot(0)).toBe(0);
    expect(overshoot(1)).toBe(1);
  });
});

describe('curated UI curves', () => {
  it('includes all curated curves in EASING_NAMES', () => {
    expect(EASING_NAMES).toContain('easeOutUi');
    expect(EASING_NAMES).toContain('easeInOutUi');
    expect(EASING_NAMES).toContain('easeDrawer');
    expect(EASING_NAMES).toContain('easeMaterial');
  });

  it('easeOutUi, easeDrawer, easeMaterial are brisk out-curves (> 0.5 at midpoint)', () => {
    expect(easeOutUi(0.5)).toBeGreaterThan(0.8);
    expect(easeDrawer(0.5)).toBeGreaterThan(0.8);
    expect(easeMaterial(0.5)).toBeGreaterThan(0.8);
  });

  it('easeInOutUi starts slow, moves fast through center, and settles smoothly', () => {
    expect(easeInOutUi(0.15)).toBeLessThan(0.15);
    expect(easeInOutUi(0.5)).toBeGreaterThan(0.5);
    expect(easeInOutUi(0.85)).toBeGreaterThan(0.9);
  });
});
