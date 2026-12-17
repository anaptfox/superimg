# Lantern arcade

Eight playable game studies, each paired with an eight-second short at 768 × 432 and 24 fps. Select a study, start its round, and use the on-screen buttons or their number keys. Single-action games also accept taps on the picture. **Watch short** plays an authored winning run. **Back to game** returns to the current round.

| Style | Study | What to watch while playing |
| --- | --- | --- |
| Lineless cutout | [The Paper Orchard](lineless/study.ts) | The lantern changes hands and then changes the silhouette of a closed gate. |
| Pixel art | [The Last Signal](pixel/study.ts) | Gold stones mark the takeoff point on a broken viaduct. |
| Ligne claire | [The Saltwater Seal](ligne-claire/study.ts) | Examine the wax seal under the lantern, then match its mark to a harbor sign. |
| UPA limited animation | [The Blink Club](upa/study.ts) | Each flash cues one tap and a different dance pose. |
| Risograph | [Harbor Overprint](risograph/study.ts) | Slide the ink plates until their printed intersection lands on the lighthouse. |
| Rough ink | [The Alder Hound](rough-ink/study.ts) | The hound's ears and eyes tell you when it will accept an open hand. |
| Painterly multiplane | [The Salt Light](painterly/study.ts) | Distinguish a steady bank of lights from the ones shifting in the marsh fog. |
| Graphic cel | [Eye of the Squall](graphic-cel/study.ts) | Read the storm hound's eye and return its lightning with a timed shield. |

## Rebuild and play

From the repository root:

```sh
pnpm exec tsc -p examples/showcase/lantern-games
just cli doctor --json
for film in examples/showcase/lantern-games/*/*.media.ts; do
  just cli-now check "$film" --for 768x432 --craft || break
  just cli-now export "$film" --for 768x432.mp4 --review || break
done
pnpm exec tsx examples/showcase/lantern-games/build-arcade.mts
pnpm exec tsx examples/showcase/lantern-games/verify-arcade.mts
```

Open `examples/showcase/lantern-games/output/index.html` directly in a browser. It contains the playable art, controls, and all eight encoded MP4s. Individual movies are in the adjacent per-style export bundles. The headless browser check plays each movie, wins each game through its controls, restarts, pauses and resumes, and compares the no-input ending with the winning ending.

Each [study](catalog.ts) supplies a drawing function, an outcome function and a sequence of timestamped actions. The [SuperImg adapter](game.ts) projects those actions with `defineInteractive()` and `recordPath()`. Live input uses the same frame clock and drawing function as the short. The shared review samples the encoded films at 0.75, 2.5, 4.75 and 7.5 seconds.
