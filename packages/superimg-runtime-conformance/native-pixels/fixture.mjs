import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { Frame } from "@foxworth/superimg";
import { encodeDisplayListBinary, lowerDisplayList } from "@foxworth/superimg/display-list";
import { RasterSurface } from "@foxworth/superimg/pixel";

export function screen() {
  // Four static ops exercise the Metal prefix cache. Keep them outside the
  // playfield so the alpha of each cell is independently observable.
  const tree = Frame(
    { width: 384, height: 289 },
    ...Array.from({ length: 4 }, (_, x) =>
      Frame({ id: "dot-" + x, x, y: 288, width: 1, height: 1, fill: "#ffffff" })),
    RasterSurface({ id: "screen", source: "game-screen", width: 24, height: 18, cell: 16, entity: "screen" }),
  );
  const frame = lowerDisplayList(tree, { width: 384, height: 289, strict: true });
  assert.equal(frame.ops.length, 5);
  const op = frame.ops[4];
  assert.equal(op.kind, "image");
  assert.equal(op.asset, "game-screen");
  assert.equal(op.pixelArt, true);
  assert.equal(op.fit, "fill");
  assert.deepEqual(op.bounds, { x: 0, y: 0, width: 384, height: 288 });
  return encodeDisplayListBinary(frame);
}

// Optional consumer qualification. No session code, catalogs or external
// recordings are required for the default Apple conformance run.
export async function gameTraces(root) {
  const fromYgg = createRequire(resolve(root, "package.json"));
  const load = name => import(pathToFileURL(fromYgg.resolve(name)).href);
  const { record, replay } = await load("@foxworth/console");
  const { catcher, snake } = await load("@foxworth/ygg/catalog");
  const ticks = count => Array(count).fill("tick");
  const traces = {};
  for (const game of [catcher, snake]) {
    assert.deepEqual([game.width, game.height], [24, 18]);
    const session = record(game, 73);
    const events = game === catcher
      ? ["action", ...ticks(6), "pause", "tick", "action", "down", "right", "right",
        ...ticks(16), "reset", "action", ...ticks(20)]
      : ["action", ...ticks(9), "up", ...ticks(4), "pause", "tick", "action", "left",
        ...ticks(9), "down", ...ticks(14), "reset", "action", ...ticks(17)];
    traces[game.id] = events.map(action => {
      session.send(action);
      const frame = session.pixels();
      const reference = replay(game, session.trace());
      assert.equal(session.snapshot(), reference.snapshot());
      assert.equal(session.score(), reference.score());
      assert.equal(session.status(), reference.status());
      const rows = reference.frame().replaceAll("\n", "");
      assert.deepEqual([...frame], Array.from(rows, cell => game.palette.indexOf(cell)));
      return Buffer.from(frame).toString("base64");
    });
    assert.ok(new Set(traces[game.id]).size > 1);
  }
  return traces;
}
