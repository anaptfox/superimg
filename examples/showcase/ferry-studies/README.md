# The last ferry

A child runs for the boat. A gust carries their cap across the water, the ferryperson catches it, and the two meet on deck for the return. The boat leaves with the cap back on the child’s head.

Nine artists each authored one eight-second film at 768 × 432 and 24 fps. The shared [blocking](shot.ts) places the feet, hands, boat and cap in world space. Each film draws its own characters, harbor and moving surfaces. For the earlier one-character acting study, see [Lantern in the wind](../lantern-studies/README.md).

## Artist’s field guide

The references below are works to study alongside the original SuperImg interpretations. Some come from film and others from print, textiles, glass or manuscript painting.

| Study | Vocabulary for directing the shot | Reference to look at |
| --- | --- | --- |
| [Shadow theatre](shadow-theatre/shadow-theatre.media.ts) | Articulated profile, backlit scrim, pierced silhouette. Leave daylight between the wrist and chin so the catch reads in silhouette. | [Lotte Reiniger on making paper silhouette films, in Sight and Sound](https://www.bfi.org.uk/sight-and-sound/features/scissors-make-films-lotte-reiniger-creating-her-magical-animations) |
| [Rubber hose](rubber-hose/rubber-hose.media.ts) | Curved limbs, pie-cut eyes, white gloves. Bend the whole arm into an arc and give the glove a moment to hold the cap. | [Fleischer Studios on Bimbo and the early Talkartoons](https://fleischerstudios.com/dogs) |
| [Linocut](linocut/linocut.media.ts) | Relief cut, ink mass, directional gouge. Cut slivers of light into the figure and turn the marks with the current. | [Sybil Andrews, *Speedway*, at the Met](https://www.metmuseum.org/art/collection/search/832545) |
| [Ink wash](ink-wash/ink-wash.media.ts) | Pooled ink, dry brush, reserved paper. Give the cap an unpainted patch of sky to cross. | [Te Wei and *Where Is Mama?* at the BFI](https://www.bfi.org.uk/sight-and-sound/features/te-wei-founding-father-chinese-animation) |
| [Stained glass](stained-glass/stained-glass.media.ts) | Lead came, jewel tone, transmitted light. Use the lead lines to divide larger planes and keep their intersections clear of the two hands. | [Harry Clarke’s *The Eve of St Agnes* at the Hugh Lane Gallery](https://hughlane.ie/arts_artists/stained-glass-room-featuring-windows-by-harry-clarke/) |
| [Art Deco travel poster](art-deco/art-deco.media.ts) | Streamlining, stepped geometry, airbrushed modeling. Give the hull a long uninterrupted sweep that points out of the harbor. | [A. M. Cassandre, *Normandie*, at MoMA](https://www.moma.org/collection/works/6091/) |
| [Sand animation](sand/sand.media.ts) | Backlit grain, swept edge, finger trail. A cleared streak through dense grains can show where the gust has passed. | [Caroline Leaf, *The Owl Who Married a Goose*, at the National Film Board of Canada](https://www.nfb.ca/film/owl_who_married_goose/) |
| [Textile appliqué](applique/applique.media.ts) | Overlaid patches, running stitch, contrasting weave. Let the cap read as a single patch when it leaves the child’s head. | [Faith Ringgold’s painted story quilt *Tar Beach* at the Guggenheim](https://www.guggenheim.org/exhibition/faith-ringgold/) |
| [Illuminated miniature](manuscript/manuscript.media.ts) | Gilding, marginal ornament, flattened space. Keep the brightest gold at the edge so the exchange remains visible in the miniature. | [The Limbourg brothers’ *Belles Heures* at the Met](https://www.metmuseum.org/art/collection/search/470306) |

## Compare the performances

Use the airborne pose at 2 seconds to judge whether the cap separates from the sky. At 3.125 seconds the ferryperson has caught it. At 4.75 seconds both hands touch it. At 7.5 seconds the widening strip of water between hull and pier shows the departure. These points and the opening run are shared by every [encoded review](review-plan.ts).

From the repository root, substitute any source path above for the linocut example.

```sh
pnpm exec tsc -p examples/showcase/ferry-studies
just cli doctor --json
just cli-now check examples/showcase/ferry-studies/linocut/linocut.media.ts --for 768x432 --craft
just cli-now export examples/showcase/ferry-studies/linocut/linocut.media.ts --for 768x432.mp4 --review
```
