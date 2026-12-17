//! Advisory navigation from a sampled entity back to a trusted constructor.
//! Use only the compilation's retained sources. Never rewrite or re-evaluate a program.
import { posix } from "node:path";
import type { EntityFrameSample, TrajectoryInspectionReport } from "@superimg/core/runtime";
import type { LoadedNodeMediaValue } from "./source.js";
import {
  type AstNode, firstObjectArgument, identifier, nodeArray, objectProperties,
  parse, stringLiteral, unwrap, verifiedImports, walk,
} from "./authoring-syntax.js";

export interface ConstructionSite {
  readonly file: string;
  /** One-based source coordinates. */
  readonly line: number;
  readonly column: number;
  /** Distinct observed trajectories which resolve to this call in the requested samples. */
  readonly sharedBy: number;
}
type Call = Omit<ConstructionSite, "sharedBy"> & {
  tag: string;
  matches: (id: string | undefined, entity: string) => boolean;
};
const constructors = new Set(["Frame", "Stack", "Text", "Image", "Video", "Fill", "Plate", "Vector", "vector"]);
const authoring = new Set(["@foxworth/superimg"]);
const cache = new WeakMap<LoadedNodeMediaValue, Map<string, Call[]>>();

function constructorTag(callee: AstNode | undefined, imports: ReadonlyMap<string, string>) {
  if (!callee) return;
  if (callee.type === "Identifier") return imports.get(identifier(callee)!);
  if (callee.type !== "MemberExpression" || callee.computed ||
      imports.get(identifier(unwrap(callee.object)) ?? "") !== "vector") return;
  const name = identifier(unwrap(callee.property));
  if (name) return "Vector" + name[0]!.toUpperCase() + name.slice(1);
}

// A nonempty literal prefix lets us match e.g. chevron-${dir}-${i}. Interpolate
// nothing from the program. Multiple possible calls always suppress the hint.
function keyMatcher(value: AstNode | undefined): ((key: string) => boolean) | undefined {
  const literal = stringLiteral(value);
  if (literal) return key => key === literal;
  if (value?.type !== "TemplateLiteral") return;
  const pieces = nodeArray(value.quasis).map(q => (q.value as { cooked?: string })?.cooked);
  if (!pieces[0] || !pieces.every((piece): piece is string => typeof piece === "string")) return;
  if (pieces.length === 1) return key => key === pieces[0];
  return key => {
    if (!key.startsWith(pieces[0]!) || !key.endsWith(pieces.at(-1)!)) return false;
    let offset = pieces[0]!.length;
    for (const part of pieces.slice(1, -1)) {
      const at = key.indexOf(part, offset);
      if (at === -1) return false;
      offset = at + part.length;
    }
    return offset <= key.length - pieces.at(-1)!.length;
  };
}

function scan(file: string, source: string, calls: Map<string, Call[]>) {
  const program = parse({ relativePath: file, source });
  const imports = verifiedImports(program, constructors, authoring);
  if (!imports.size) return;
  const starts = [0];
  for (let i = 0; i < source.length; i++) if (source[i] === "\n") starts.push(i + 1);
  walk(program, node => {
    if (node.type !== "CallExpression") return;
    const tag = constructorTag(unwrap(node.callee), imports);
    const props = firstObjectArgument(node);
    if (!tag || !props) return;
    const attributes = objectProperties(props);
    if (attributes.some(a => a.computed || a.node.type === "SpreadElement")) return;
    const id = attributes.find(a => a.name === "id");
    const entity = attributes.find(a => a.name === "entity");
    const hasId = keyMatcher(id?.value), hasEntity = keyMatcher(entity?.value);
    if ((!hasId && !hasEntity) || (id && !hasId) || (entity && !hasEntity)) return;
    let lo = 0, hi = starts.length;
    while (hi - lo > 1) {
      const mid = (lo + hi) >>> 1;
      if (starts[mid]! <= node.start) lo = mid;
      else hi = mid;
    }
    const list = calls.get(tag) ?? [];
    list.push({ file, line: lo + 1, column: node.start - starts[lo]! + 1, tag,
      matches: (key, name) => (hasId ? key !== undefined && hasId(key) : key === undefined) &&
        (hasEntity ? hasEntity(name) : name === key) });
    calls.set(tag, list);
  });
}

function index(loaded: LoadedNodeMediaValue): Map<string, Call[]> {
  const previous = cache.get(loaded);
  if (previous) return previous;
  const calls = new Map<string, Call[]>();
  const { sources, sourcesContent } = loaded.bundle.sourceMap;
  const entry = loaded.source.relativePath.replaceAll("\\", "/");
  const names = sources.map(s => s.replaceAll("\\", "/"));
  // Anchor map paths to the unique entry. A compiler's virtual paths need
  // not be relative to process.cwd(), especially for an imported helper.
  const entries = names.filter(s => s === entry || s.endsWith("/" + entry));
  if (entries.length !== 1 || !sourcesContent) return calls;
  const base = posix.dirname(entries[0]!);
  for (const [i, name] of names.entries()) {
    const source = sourcesContent[i];
    if (!source?.includes("@foxworth/superimg") || !/\.[cm]?[jt]sx?$/.test(name)) continue;
    const file = posix.join(posix.dirname(entry), posix.relative(base, name));
    if (file.startsWith("../") || file.split("/").includes("node_modules") || posix.isAbsolute(file)) continue;
    try { scan(file, source, calls); }
    catch { /* Optional hints cannot prevent observation of the underlying movie. */ }
  }
  cache.set(loaded, calls);
  return calls;
}

export function constructionSites(
  loaded: LoadedNodeMediaValue, report: TrajectoryInspectionReport,
): ReadonlyMap<EntityFrameSample, ConstructionSite> {
  const calls = index(loaded);
  const sites = new Map<EntityFrameSample, ConstructionSite>();
  const groups = new Map<Call, Set<number>>();
  const matched = new Map<EntityFrameSample, Call>();
  for (const [n, trajectory] of report.trajectories.entries()) {
    for (const sample of trajectory.samples) {
      const hits = calls.get(sample.tag)?.filter(c => c.matches(sample.id, trajectory.entity));
      if (hits?.length !== 1) continue;
      const call = hits[0]!;
      const tracks = groups.get(call) ?? new Set<number>();
      tracks.add(n);
      groups.set(call, tracks);
      matched.set(sample, call);
    }
  }
  for (const [sample, call] of matched) {
    const { file, line, column } = call;
    sites.set(sample, { file, line, column, sharedBy: groups.get(call)!.size });
  }
  return sites;
}
