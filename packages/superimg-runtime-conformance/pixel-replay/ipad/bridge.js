// No DOM or player required. JavaScriptCore returns a borrowed typed array.
// Swift copies it before the next JS call, then owns rendering and playback.
import { studies, length } from "../studies.js";

let sampler;
const plane = new Uint8Array(length);
export function select(index) {
  const { program } = studies[index];
  sampler = program.createSampler();
  return program.palette;
}
export function sample(frame) {
  sampler.sampleInto(frame, plane);
  return plane;
}
