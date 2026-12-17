# Lantern in the wind

Eight four-second animation studies share one acting problem. A traveler carries a lantern along a hillside at dusk. A gust threatens the flame. The traveler shelters it, then relaxes. Watch the first pass with your eye on the light and the second with your eye on the traveler’s hand.

## Fleet plan

One Sol artist owns each film from layout through animation. All eight artists work at 768 × 432 and 24 fps. The fixed action and running time make the performances comparable. Each artist chooses their own character, landscape, palette and exposure timing.

| Study | Art direction | Question for the artist |
| --- | --- | --- |
| [Lineless cutout](lineless/lineless.media.ts) | Overlapping silhouettes, grouped values, cut edges | Can the shielding hand read where two shapes overlap without an ink outline? |
| [UPA limited animation](upa/upa.media.ts) | Asymmetrical layout, angular caricature, held poses | How few poses does it take to make the gust land? |
| [Ligne claire](ligne-claire/ligne-claire.media.ts) | Even-weight contour, flat local color, selective interior detail | Where can the landscape lose detail to give the lantern room? |
| [Pixel art](pixel/pixel.media.ts) | Pixel clusters, stepped diagonals, sprite poses | How small can the hand and flame become while their relationship stays legible? |
| [Risograph](risograph/risograph.media.ts) | Spot inks, overprint, misregistration, paper grain | Where does the overlap between inks describe a new shape? |
| [Rough ink](rough-ink/rough-ink.media.ts) | Searching contour, line boil, held drawings | How much can a contour wander while the hand still looks steady? |
| [Painterly multiplane](painterly/painterly.media.ts) | Broken color, atmospheric perspective, layered brush marks | Can depth and wind register through the landscape before the traveler reacts? |
| [Graphic cel](graphic-cel/graphic-cel.media.ts) | Hard-edged shadow, rim light, key poses, accent frames | Which pose and shadow shape make the instant of impact legible? |

## Render and compare

From the repository root, build the renderer and check the native runtime once. Substitute a study’s path from the table to check and export it.

```sh
pnpm exec tsc -p examples/showcase/lantern-studies
just cli doctor --json
just cli-now check examples/showcase/lantern-studies/upa/upa.media.ts --for 768x432 --craft
just cli-now export examples/showcase/lantern-studies/upa/upa.media.ts --for 768x432.mp4 --review
```

The shared review plan samples the encoded movies at frames 12, 54 and 93. Compare the silhouette at frame 12, the hand and light at frame 54, and the resting pose at frame 93. Play the whole clip to judge the spacing between poses and the delay between wind, cloth and flame.
