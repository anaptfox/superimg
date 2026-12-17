import type { ReviewPlan } from "@foxworth/superimg";
export default {
  schemaVersion: 1,
  beats: [
    { id: "opening", label: "Opening", at: "0.75s" },
    { id: "first-action", label: "First move", at: "2.5s" },
    { id: "turn", label: "Consequence", at: "4.75s" },
    { id: "ending", label: "Ending", at: "7.5s" },
  ],
} satisfies ReviewPlan;
