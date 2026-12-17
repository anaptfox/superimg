import { build } from "vite";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
export async function makePlayer(output, shot) {
  const result = await build({
    configFile: false,
    root: import.meta.dirname,
    build: {
      write: false,
      lib: {
        entry: join(import.meta.dirname, "player.js"),
        formats: ["iife"],
        name: "Afterglow",
      },
    },
  });
  const code = [result]
    .flat()
    .flatMap((x) => x.output)
    .filter((x) => x.type === "chunk");
  if (code.length !== 1) throw Error("Expected one offline script");
  const read = async (name) =>
    (await readFile(join(output, name))).toString("base64");
  const frame = {
    width: shot.width,
    height: shot.height,
    names: shot.names,
    regions: shot.regions,
    data: Buffer.from(shot.data).toString("base64"),
    palette: Buffer.from(shot.palette).toString("base64"),
  };
  const template = await readFile(
    join(import.meta.dirname, "player.html"),
    "utf8",
  );
  const html = template
    .replace("FRAME_DATA", () => JSON.stringify(frame))
    .replace(
      "MOVIE_DATA",
      "data:video/mp4;base64," + (await read("Afterglow-II.mp4")),
    )
    .replace("POSTER_DATA", "data:image/png;base64," + (await read("230.png")))
    .replace("PLAYER_CODE", () =>
      code[0].code.replace(/<\/script/gi, "<\\/script"),
    );
  await writeFile(join(output, "Afterglow-II.html"), html);
}
