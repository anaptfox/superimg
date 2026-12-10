import type { ReviewPlan } from "@foxworth/superimg";

// Use the same encoded frames so the eight performances can be compared side by side.
export default {
  schemaVersion: 1,
  beats: [
    { id: "carry", label: "Carry", at: "0.5s" },
    { id: "shield", label: "Shield", at: "2.25s" },
    { id: "settle", label: "Settle", at: "3.875s" },
  ],
} satisfies ReviewPlan;
