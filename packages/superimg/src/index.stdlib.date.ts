import * as helpers from "@superimg/stdlib/date";
export * from "@superimg/stdlib/date";
export const date = Object.freeze({ ...helpers, capability: "date" as const });
