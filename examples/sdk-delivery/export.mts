import { mkdir, writeFile } from "node:fs/promises";
import { exportMedia, init, planOutputs, verify } from "@foxworth/superimg/runtime";
import { film, mark, replay, still } from "./show.mts";

// Plan the whole order first. An unsupported format or missing edition stops
// the order here, before we launch a browser or write any files.
const order = {
  film: planOutputs(film, { editions: ["root", "vertical"] }),
  still: planOutputs(still),
  mark: planOutputs(mark),
  replay: planOutputs(replay),
};

for (const plan of Object.values(order)) {
  const review = verify(plan);
  if (!review.ok) throw new Error(JSON.stringify(review.results.map(result => result.report.findings)));
}

const folder = new URL("output/", import.meta.url);
await mkdir(folder, { recursive: true });
const runtime = await init();
try {
  for (const [name, plan] of Object.entries(order)) {
    const bundle = await exportMedia(plan, { runtime });
    try {
      for (const file of bundle.artifacts) {
        const path = new URL(`${name}-${file.coordinates.editionId}.${file.path.split(".").pop()}`, folder);
        await writeFile(path, await file.bytes());
        console.log(path.pathname, file.byteLength);
      }
    } finally {
      await bundle.dispose();
    }
  }
} finally {
  await runtime.dispose();
}
