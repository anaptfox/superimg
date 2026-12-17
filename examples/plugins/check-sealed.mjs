import { fileURLToPath } from "node:url";
import { buildMod } from "@foxworth/sigil";

const entry = fileURLToPath(new URL("./theme-review.mod.ts", import.meta.url));
const built = await buildMod(entry);
if (!built.budgeted || built.bytes <= 0 || !/^[a-f0-9]{64}$/u.test(built.sha256)) {
  throw new Error("Sigil did not produce a budgeted sealed build for theme-review.mod.ts");
}
process.stdout.write(`${JSON.stringify({ entry, sha256: built.sha256, bytes: built.bytes, budgeted: built.budgeted })}\n`);
