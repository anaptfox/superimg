import { createPixelInspector } from "@foxworth/superimg/pixel";
import { lighting } from "./ocean";
const byId = (id) => document.getElementById(id);
const movie = byId("film"),
  grid = byId("grid"),
  slider = byId("hour"),
  info = byId("info");
const source = JSON.parse(byId("frame").textContent);
const decode = (value) => Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
const snapshot = {
  ...source,
  data: decode(source.data),
  palette: decode(source.palette),
};
const inspector = createPixelInspector(snapshot);
const pick = byId("ink");
let slot = snapshot.names.glint,
  solo = false;
const view = inspector.mount(grid, (cell) => {
  slot = cell.index;
  solo = false;
  show();
});
function selection() {
  const { rgba, count } = inspector.color(slot);
  pick.value =
    "#" +
    Array.from(rgba.slice(0, 3), (v) => v.toString(16).padStart(2, "0")).join(
      "",
    );
  info.textContent =
    "Slot " + slot + " · " + count.toLocaleString("en-US") + " cells";
  byId("solo").textContent = solo ? "Show all" : "Isolate";
}
selection();
function show() {
  movie.pause();
  movie.hidden = true;
  grid.hidden = false;

  view.isolate(solo ? slot : undefined);
  if (solo && slot === snapshot.names.glint) {
    const ctx = grid.getContext("2d");
    ctx.fillStyle = "#fff3aa";
    for (const id of ["whale.eye", "boat.lantern"]) {
      const { x, y } = inspector.region(id);
      for (const i of [-1, 1])
        for (const j of [-1, 1]) {
          ctx.fillRect(x + 7 * i, y + 7 * j, -3 * i, 1);
          ctx.fillRect(x + 7 * i, y + 7 * j, 1, -3 * j);
        }
    }
  }
  selection();
  byId("watch").setAttribute("aria-pressed", "false");
}
function change() {
  solo = false;
  inspector.setPalette(lighting(Number(slider.value)));
  document
    .querySelectorAll("[data-time]")
    .forEach((b) =>
      b.setAttribute("aria-pressed", String(b.dataset.time === slider.value)),
    );
  show();
}
slider.oninput = change;
document.querySelectorAll("[data-time]").forEach(
  (b) =>
    (b.onclick = () => {
      slider.value = b.dataset.time;
      change();
    }),
);
byId("solo").onclick = () => {
  solo = !solo;
  show();
};
byId("glint").onclick = () => {
  slot = snapshot.names.glint;
  solo = true;
  show();
};
pick.oninput = () => {
  inspector.recolor(slot, pick.value);
  show();
};
byId("watch").onclick = () => {
  grid.hidden = true;

  movie.hidden = false;
  document
    .querySelectorAll("[data-time]")
    .forEach((b) => b.setAttribute("aria-pressed", "false"));
  byId("watch").setAttribute("aria-pressed", "true");
  movie.play().catch(() => {});
};
