//! Shared source syntax for exact edit bindings and advisory construction sites.
import { parseSync } from "oxc-parser";

export type AstNode = {
  type: string;
  start: number;
  end: number;
  [key: string]: unknown;
};

type PropertyInfo = Readonly<{
  node: AstNode;
  name?: string;
  value?: AstNode;
  computed: boolean;
}>;

export function parse(file: { relativePath: string; source: string }): AstNode {
  const result = parseSync(file.relativePath, file.source, {
    range: true,
    sourceType: "module",
    showSemanticErrors: true,
  });
  const firstError = result.errors.find((error) => error.severity === "Error");
  if (firstError) {
    throw new SyntaxError(
      `${file.relativePath}: ${firstError.message || "could not parse media source"}`,
    );
  }
  return result.program as unknown as AstNode;
}

export function walk(root: AstNode, visit: (node: AstNode) => void): void {
  const seen = new Set<object>();
  const descend = (value: unknown): void => {
    if (!value || typeof value !== "object" || seen.has(value as object)) return;
    seen.add(value as object);
    if (isNode(value)) visit(value);
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      if (key === "parent" || key === "range") continue;
      if (Array.isArray(child)) for (const item of child) descend(item);
      else descend(child);
    }
  };
  descend(root);
}

export function firstObjectArgument(call: AstNode): AstNode | undefined {
  const first = nodeArray(call.arguments)[0];
  const unwrapped = unwrap(first);
  return unwrapped?.type === "ObjectExpression" ? unwrapped : undefined;
}

export function objectProperties(object: AstNode): PropertyInfo[] {
  return nodeArray(object.properties).map((node) => {
    if (node.type === "SpreadElement") return { node, computed: false };
    const name = staticPropertyName(node);
    const value = isNode(node.value) ? unwrap(node.value) : undefined;
    return {
      node,
      ...(name === undefined ? {} : { name }),
      ...(value === undefined ? {} : { value }),
      computed: node.computed === true,
    };
  });
}

export function findProperty(
  properties: readonly PropertyInfo[],
  name: string,
): PropertyInfo | undefined {
  return properties.find((property) => property.name === name);
}

function staticPropertyName(property: AstNode): string | undefined {
  const key = unwrap(property.key);
  if (!key) return undefined;
  return identifier(key) ?? stringLiteral(key);
}

export function identifier(node: AstNode | undefined): string | undefined {
  return node?.type === "Identifier" && typeof node.name === "string"
    ? node.name
    : undefined;
}

export function stringLiteral(node: AstNode | undefined): string | undefined {
  if (!node || node.type !== "Literal" || typeof node.value !== "string") return undefined;
  return node.value;
}

export function unwrap(value: unknown): AstNode | undefined {
  if (!isNode(value)) return undefined;
  let node = value;
  while (
    node.type === "ParenthesizedExpression" ||
    node.type === "TSAsExpression" ||
    node.type === "TSSatisfiesExpression" ||
    node.type === "TSTypeAssertion" ||
    node.type === "TSNonNullExpression"
  ) {
    if (!isNode(node.expression)) break;
    node = node.expression;
  }
  return node;
}

function isNode(value: unknown): value is AstNode {
  return !!value && typeof value === "object" &&
    typeof (value as AstNode).type === "string" &&
    typeof (value as AstNode).start === "number" &&
    typeof (value as AstNode).end === "number";
}

export function nodeArray(value: unknown): AstNode[] {
  return Array.isArray(value) ? value.filter(isNode) : [];
}

/** A shadow anywhere disables that local name, even outside the shadowing scope. */
export function verifiedImports(program: AstNode, known: ReadonlySet<string>, trustedSources: ReadonlySet<string>) {
  const imports = new Map<string, string>();
  for (const declaration of nodeArray(program.body)) {
    const source = stringLiteral(unwrap(declaration.source));
    if (declaration.type !== "ImportDeclaration" || !source || !trustedSources.has(source) || declaration.importKind === "type") continue;
    for (const spec of nodeArray(declaration.specifiers)) {
      if (spec.type !== "ImportSpecifier" || spec.importKind === "type") continue;
      const imported = identifier(unwrap(spec.imported));
      const local = identifier(unwrap(spec.local));
      if (imported && local && known.has(imported)) imports.set(local, imported);
    }
  }
  const shadowed = new Set<string>();
  const addPattern = (value: unknown): void => {
    if (!isNode(value)) return;
    if (value.type === "Identifier") { if (typeof value.name === "string") shadowed.add(value.name); return; }
    if (value.type === "Property") { addPattern(value.value); return; }
    if (value.type === "AssignmentPattern") { addPattern(value.left); return; }
    if (value.type === "RestElement") { addPattern(value.argument); return; }
    if (value.type === "ObjectPattern") for (const prop of nodeArray(value.properties)) addPattern(prop);
    if (value.type === "ArrayPattern") for (const item of nodeArray(value.elements)) addPattern(item);
  };
  walk(program, (node) => {
    if (node.type === "VariableDeclarator" || node.type === "ClassDeclaration" || node.type === "FunctionDeclaration" || node.type === "FunctionExpression" || node.type === "ClassExpression") addPattern(node.id);
    if (node.type === "FunctionDeclaration" || node.type === "FunctionExpression" || node.type === "ArrowFunctionExpression") for (const param of nodeArray(node.params)) addPattern(param);
    if (node.type === "CatchClause") addPattern(node.param);
  });
  for (const name of shadowed) imports.delete(name);
  return imports;
}
