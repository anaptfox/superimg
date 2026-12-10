import type { ReviewPlan } from "@foxworth/superimg";

export default {
  schemaVersion: 1,
  beats: [
    { id: "run", label: "Run", at: "0.75s" },
    { id: "gust", label: "Airborne", at: "2s" },
    { id: "catch", label: "Catch", at: "3.125s" },
    { id: "exchange", label: "Handoff", at: "4.75s" },
    { id: "leave", label: "Departure", at: "7.5s" },
  ],
} satisfies ReviewPlan;
