import { parseSync, Visitor, type Expression } from "oxc-parser";
import { compilePreparedExpression } from "./prepared-expression.js";

function path(node: Expression): string | undefined {
  if (node.type === "Identifier") return node.name;
  if (node.type === "MemberExpression" && !node.computed && node.property.type === "Identifier") {
    const base = path(node.object);
    if (base) return base + "." + node.property.name;
  }
  return undefined;
}

/**
 * Discover candidate numeric signals, never a guarantee of a binding. In particular,
 * data and state aliases are hypotheses which must pass the frame compiler's oracle.
 */
export function discoverPreparedSignals(
  source: string,
  inputs: readonly string[],
  stateFields: readonly string[],
  fixed: Record<string, unknown> = {},
): (string | number)[][] {
  const parsed = parseSync("scene.media.ts", source, { preserveParens: false });
  if (parsed.errors.length) throw new Error(parsed.errors[0]!.message);
  const program = parsed.program;
  const exported = program.body.find((statement) => statement.type === "ExportDefaultDeclaration");
  const call = exported?.declaration;
  if (call?.type !== "CallExpression") return [];
  const config = call.arguments[0];
  if (config?.type !== "ObjectExpression") return [];
  const property = config.properties.find(
    (p) => p.type === "Property" && !p.computed && p.key.type === "Identifier" && p.key.name === "render",
  );
  if (property?.type !== "Property") return [];
  const render = property.value;
  if (render.type !== "FunctionExpression" && render.type !== "ArrowFunctionExpression") return [];
  const context = render.params[0];
  const body = render.body;
  if (context?.type !== "Identifier" || !body) return [];

  const symbols: Record<string, string | number> = Object.create(null);
  for (const field of ["frame", "seconds", "progress"]) {
    symbols[context.name + ".timeline." + field] = field;
  }
  const dataRoots = [context.name + ".data", context.name + ".inputs", "data"];
  for (const root of dataRoots) {
    for (const field of inputs) symbols[root + "." + field] = "input:" + field;
    for (const [key, value] of Object.entries(fixed)) {
      if (typeof value === "number" && !inputs.includes(key)) symbols[root + "." + key] = value;
    }
  }
  for (const field of stateFields) symbols[context.name + ".state.values." + field] = "state:" + field;

  function specialize(node: Expression): Expression {
    if (node.type !== "ConditionalExpression") return node;
    const test = path(node.test);
    for (const root of dataRoots) {
      if (!test?.startsWith(root + ".")) continue;
      const key = test.slice(root.length + 1);
      if (Object.hasOwn(fixed, key) && typeof fixed[key] === "boolean") {
        return fixed[key] ? node.consequent : node.alternate;
      }
    }
    return node;
  }

  const text = (node: Expression) => source.slice(node.start, node.end);
  const declarations: string[] = [];
  if (body.type === "BlockStatement") {
    for (const statement of body.body) {
      if (statement.type !== "VariableDeclaration" || statement.kind !== "const") continue;
      for (const { id, init } of statement.declarations) {
        if (id.type !== "Identifier" || !init) continue;
        let value = specialize(init);
        // Numeric input with a default, e.g. Number(data.rate ?? 1).
        if (
          value.type === "CallExpression" &&
          path(value.callee) === "Number" &&
          value.arguments.length === 1 &&
          value.arguments[0]!.type !== "SpreadElement"
        ) {
          value = value.arguments[0]!;
        }
        if (
          value.type === "LogicalExpression" &&
          value.operator === "??" &&
          Object.hasOwn(symbols, path(value.left) ?? "")
        )
          value = value.left;
        // A guarded pose read, e.g. typeof pose.x === "number" ? pose.x : 0.
        if (
          value.type === "ConditionalExpression" &&
          value.test.type === "BinaryExpression" &&
          value.test.operator === "===" &&
          value.test.left.type === "UnaryExpression" &&
          value.test.left.operator === "typeof" &&
          value.test.right.type === "Literal" &&
          value.test.right.value === "number"
        ) {
          const access = path(value.consequent);
          const field = access?.split(".").at(-1);
          if (field && stateFields.includes(field) && access === path(value.test.left.argument)) {
            symbols[id.name] = "state:" + field;
          }
        }
        declarations.push("const " + id.name + " = " + text(value) + ";");
      }
    }
  }
  const locals = declarations.join("\n");
  const signals = new Map<string, (string | number)[]>();
  new Visitor({
    ObjectExpression(object) {
      if (object.start < body.start || object.end > body.end) return;
      for (const node of object.properties) {
        if (node.type !== "Property" || node.method || node.computed || node.value.type === "Literal")
          continue;
        try {
          const signal = compilePreparedExpression(locals, text(specialize(node.value)), symbols);
          if (
            signal.some(
              (t) => typeof t === "string" && /^(frame|seconds|progress|input:.*|state:.*)$/u.test(t),
            )
          ) {
            signals.set(JSON.stringify(signal), signal);
          }
        } catch {
          // Non-numeric and unsupported properties are expected. The caller's
          // byte-for-byte comparison must still reject unmatched changing fields.
        }
      }
    },
  }).visit(program);
  return [...signals.values()];
}
