import lineless from "./lineless/study";
import pixel from "./pixel/study";
import ligne from "./ligne-claire/study";
import upa from "./upa/study";
import riso from "./risograph/study";
import rough from "./rough-ink/study";
import paint from "./painterly/study";
import cel from "./graphic-cel/study";
import type { Study } from "./game";

export const catalog: readonly { slug: string; style: string; study: Study }[] = [
  { slug: "lineless", style: "Lineless cutout", study: lineless },
  { slug: "pixel", style: "Pixel art", study: pixel },
  { slug: "ligne-claire", style: "Ligne claire", study: ligne },
  { slug: "upa", style: "UPA limited animation", study: upa },
  { slug: "risograph", style: "Risograph", study: riso },
  { slug: "rough-ink", style: "Rough ink", study: rough },
  { slug: "painterly", style: "Painterly multiplane", study: paint },
  { slug: "graphic-cel", style: "Graphic cel", study: cel },
];
