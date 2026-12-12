#!/usr/bin/env node
/** Rewrite known 0.4 SDK import moves. Leave ambiguous source intact for review. */
import { lstatSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

const sdk = "@foxworth/superimg";
const moves = new Map([
  [sdk + "/interactive/define", sdk + "/interactive"],
  [sdk + "/interactive/player", sdk + "/interactive"],
  [sdk + "/react/interactive", sdk + "/react"],
  [sdk + "/player/dom", sdk + "/player"],
]);
const describeMoves = new Map([
  ...["describeMedia", "MediaDescription"].map(name => [name, sdk + "/runtime/html"]),
  ...["buildFontLinks", "buildContactSheetHtml", "ContactSheetOptions", "fontStylesheetLinks"]
    .map(name => [name, sdk + "/inspection"]),
]);

export function migrate(source, filename = "media.ts") {
  const file = ts.createSourceFile(filename, source, ts.ScriptTarget.Latest, true);
  const edits = [], manual = [];
  function review(node, reason) {
    const line = file.getLineAndCharacterOfPosition(node.getStart()).line + 1;
    manual.push({ line, reason });
  }
  if (file.parseDiagnostics.length) {
    return { source, manual: [{ line: 1, reason: "Fix syntax errors before migration" }] };
  }

  function rewrite(statement, specifier) {
    const path = specifier.text;
    const quote = source[specifier.getStart()];
    const redirect = target => edits.push([specifier.getStart(), specifier.end, quote + target + quote]);
    if (moves.has(path)) return redirect(moves.get(path));
    if (path === sdk + "/player/deck") return review(statement, "Move deck playback to a Podium adapter");
    if (path === sdk + "-cli/interactions") return review(statement, "Review the standalone interactions package");
    if (/^superimg(?:\/|$)/.test(path)) return review(statement, "Identify the unscoped SDK version first");
    if (path !== sdk && path !== sdk + "/runtime/describe") return;

    const importing = ts.isImportDeclaration(statement);
    const clause = importing ? statement.importClause : statement;
    const bindings = importing ? clause?.namedBindings : statement.exportClause;
    if (!bindings || !(ts.isNamedImports(bindings) || ts.isNamedExports(bindings)) || !bindings.elements.length) {
      return review(statement, "Review namespace, wildcard or side-effect usage of " + path);
    }
    const groups = new Map();
    for (const binding of bindings.elements) {
      const name = (binding.propertyName ?? binding.name).text;
      const target = path === sdk
        ? (name === "sequence" ? sdk + "/compose" : path)
        : describeMoves.get(name);
      if (!target) return review(statement, "Unknown legacy symbol " + name);
      if (!groups.has(target)) groups.set(target, []);
      groups.get(target).push(binding.getText());
    }
    if (groups.size === 1 && groups.has(path)) return;
    if (importing && clause.name) return review(statement, "Split the default and named imports first");
    if (groups.size === 1) return redirect(groups.keys().next().value);
    if (statement.attributes || /\/\*|\/\//.test(statement.getText())) {
      return review(statement, "Split manually to preserve comments or import attributes");
    }
    const start = statement.getStart();
    const indent = source.slice(source.lastIndexOf("\n", start - 1) + 1, start).match(/^\s*/)[0];
    const newline = source.includes("\r\n") ? "\r\n" : "\n";
    const prefix = (importing ? "import " : "export ") + (clause.isTypeOnly ? "type " : "");
    const suffix = source.slice(specifier.end, statement.end);
    const split = Array.from(groups, ([target, names]) =>
      prefix + "{ " + names.join(", ") + " } from " + quote + target + quote + suffix
    ).join(newline + indent);
    edits.push([start, statement.end, split]);
  }

  function visit(node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) rewrite(node, node.moduleSpecifier);
      return;
    }
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const specifier = node.arguments[0];
      if (specifier && ts.isStringLiteralLike(specifier) && moves.has(specifier.text)) {
        rewrite(node, specifier);
        return;
      }
    }
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      const text = node.text;
      if (text.includes(sdk) && (/\b(import|export)\b/.test(text) || text === sdk ||
          moves.has(text) || ["/runtime/describe", "/player/deck", "-cli/interactions"].includes(text.slice(sdk.length)))) {
        review(node, "Review generated source, dynamic import or module reference");
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  for (const [start, end, replacement] of edits.reverse()) {
    source = source.slice(0, start) + replacement + source.slice(end);
  }
  return { source, manual };
}

const skip = new Set(["node_modules", "dist", "build", "coverage", "out", "vendor", "target"]);
function* files(path) {
  const stat = lstatSync(path);
  if (stat.isDirectory()) {
    for (const name of readdirSync(path)) {
      if (!name.startsWith(".") && !skip.has(name)) yield* files(join(path, name));
    }
  } else if (stat.isFile() && /\.[cm]?[jt]sx?$/.test(path)) {
    yield resolve(path);
  }
}

function run(args) {
  const write = args.includes("--write");
  const paths = args.filter(arg => arg !== "--write");
  if (!paths.length || paths.some(path => path.startsWith("-"))) {
    console.error("Usage: node scripts/migrate-04.mjs [--write] <file-or-dir>...");
    process.exitCode = 2;
    return;
  }
  let changed = 0, pending = 0;
  for (const path of new Set(paths.flatMap(root => [...files(root)]))) {
    const before = readFileSync(path, "utf8");
    if (!before.includes("superimg")) continue;
    const result = migrate(before, path);
    if (result.source !== before) {
      if (write) writeFileSync(path, result.source);
      console.log(write ? "Updated" : "Would update", path);
      changed++;
    }
    for (const { line, reason } of result.manual) {
      console.log("Manual", path + ":" + line, reason);
      pending++;
    }
  }
  console.log(write ? "Write" : "Dry run", changed, "file(s) changed,", pending, "manual case(s)");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) run(process.argv.slice(2));
