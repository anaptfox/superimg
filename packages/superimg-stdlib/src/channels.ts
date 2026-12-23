/** Deterministically sample named animation channels into one property record. */
export type Channel<T = unknown> = (time: number) => Readonly<Record<string, T>>;

export function channels<T = unknown>(writers: Readonly<Record<string, Channel<T>>>) {
  const names = Object.keys(writers).sort();
  return (time: number): Readonly<Record<string, T>> => {
    if (!Number.isFinite(time)) throw new RangeError("channel time must be finite");
    const result: Record<string, T> = Object.create(null);
    const owners = new Map<string, string>();
    for (const name of names) {
      const values = writers[name]!(time);
      for (const key of Object.keys(values).sort()) {
        const prior = owners.get(key);
        if (prior !== undefined) throw new Error(`property "${key}" has conflicting channel writers "${prior}" and "${name}"`);
        if (typeof values[key] === "number" && !Number.isFinite(values[key])) throw new RangeError("channel values must be finite");
        owners.set(key, name);
        result[key] = values[key]!;
      }
    }
    return result;
  };
}
