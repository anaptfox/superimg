//! Compile-time proof that the root owns the complete authoring type surface.

import {
  Frame,
  Stack,
  Text,
  Fill,
  Image,
  Video,
  Plate,
  Html,
  Vector,
  vector,
  type AssetDeclaration as RootAssetDeclaration,
  type AssetKind as RootAssetKind,
  type CollectionEntryIdResolver as RootCollectionEntryIdResolver,
  type DefineHtmlAnimatedInput as RootDefineHtmlAnimatedInput,
  type DefineHtmlStaticInput as RootDefineHtmlStaticInput,
  type DefineSvgAnimatedInput as RootDefineSvgAnimatedInput,
  type DefineSvgStaticInput as RootDefineSvgStaticInput,
  type MediaBlendMode as RootMediaBlendMode,
  type MediaChild as RootMediaChild,
  type MediaNode as RootMediaNode,
  type TailwindConfig as RootTailwindConfig,
} from "../index.js";
import { Code } from "../index.code.js";

type RootAuthoringTypes = readonly [
  RootAssetDeclaration,
  RootAssetKind,
  RootCollectionEntryIdResolver<{ slug: string }>,
  RootDefineHtmlAnimatedInput,
  RootDefineHtmlStaticInput,
  RootDefineSvgAnimatedInput,
  RootDefineSvgStaticInput,
  RootMediaBlendMode,
  RootTailwindConfig,
];

export const authoringTypeParity: RootAuthoringTypes extends readonly unknown[] ? true : false = true;

// Compile-time proof that all authoring primitives & vector.* elements are assignable to MediaChild / MediaNode.
export function verifyPrimitiveAssignability(): readonly [RootMediaNode, ...RootMediaChild[]] {
  const rect: RootMediaChild = vector.rect({ width: 10, height: 10, blendMode: "darken" });
  const circle: RootMediaChild = vector.circle({ cx: 5, cy: 5, r: 4, blendMode: "screen" });
  const path: RootMediaChild = vector.path({ d: "M0 0 L10 10", blendMode: "multiply" });
  const group: RootMediaNode = vector.group({ blendMode: "exclusion" }, rect, circle, path);
  const svg: RootMediaNode = Vector({ width: 100, height: 100 }, group);
  const code: RootMediaChild = Code({ code: "const x = 1;", blendMode: "overlay" });
  const root: RootMediaNode = Frame(
    { width: 100, height: 100, blendMode: "soft-light" },
    Fill({ color: "#000" }),
    Stack({ direction: "column" }, Text({}, "hi"), Image({ src: "a.png", width: 10, height: 10 }), Video({ src: "a.mp4", width: 10, height: 10 }), Plate({ src: "a.mp4", width: 10, height: 10 }), Html({ id: "h", width: 10, height: 10, html: "<div/>" }), svg, code),
  );
  return [root, rect, circle, path, group, svg, code];
}
