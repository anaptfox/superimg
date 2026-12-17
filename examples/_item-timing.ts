/** Split director progress by reading weight, keeping earlier items visible. */
export function itemTiming(
  weights: readonly number[],
  progress: number,
  { lead = 0.05, trail = 0.05, enter = 0.35 } = {},
) {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const span = Math.max(0.001, 1 - lead - trail);
  let start = lead;
  return weights.map(weight => {
    const duration = span * weight / total;
    const local = (progress - start) / duration;
    start += duration;
    return {
      state: local < 0 ? "hidden" : local < enter ? "entering" : "revealed",
      slot: Math.max(0, Math.min(1, local)),
      enter: 1 - (1 - Math.max(0, Math.min(1, local / enter))) ** 3,
    };
  });
}
