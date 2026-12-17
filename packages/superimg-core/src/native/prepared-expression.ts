import { parseSync, type BindingPattern, type Expression } from "oxc-parser";

type Token = number | string;
const binary = new Map<string, (a: number, b: number) => number>([
  ["add", (a, b) => a + b],
  ["sub", (a, b) => a - b],
  ["mul", (a, b) => a * b],
  ["div", (a, b) => a / b],
  ["mod", (a, b) => a % b],
  ["pow", Math.pow],
  ["max", Math.max],
  ["min", Math.min],
]);
const unary = new Map<string, (a: number) => number>([
  ["neg", (a) => -a],
  ["round4", (a) => Math.round(a * 10000) / 10000],
  ["round", Math.round],
  ["cos", Math.cos],
  ["sin", Math.sin],
  ["abs", Math.abs],
  ["floor", Math.floor],
  ["ceil", Math.ceil],
]);
const operators = new Map([
  ["+", "add"],
  ["-", "sub"],
  ["*", "mul"],
  ["/", "div"],
  ["%", "mod"],
  ["**", "pow"],
]);
const variables = /^(?:frame|progress|seconds|(?:input|state):[^:\s]+)$/u;

function parse(source: string) {
  const result = parseSync("expression.ts", source, { showSemanticErrors: true, preserveParens: false });
  if (result.errors.length) throw new Error(result.errors[0]!.message);
  return result.program.body;
}

function dottedName(node: Expression): string {
  if (node.type === "Identifier") return node.name;
  if (
    node.type === "MemberExpression" &&
    !node.computed &&
    !node.optional &&
    node.property.type === "Identifier"
  ) {
    return dottedName(node.object) + "." + node.property.name;
  }
  throw new Error("Expected a static identifier or dotted path");
}

function bindsMath(pattern: BindingPattern): boolean {
  switch (pattern.type) {
    case "Identifier":
      return pattern.name === "Math";
    case "AssignmentPattern":
      return bindsMath(pattern.left);
    case "ObjectPattern":
      return pattern.properties.some((p) => bindsMath(p.type === "RestElement" ? p.argument : p.value));
    case "ArrayPattern":
      return pattern.elements.some((e) => e !== null && bindsMath(e.type === "RestElement" ? e.argument : e));
  }
}

function finite(value: number): number {
  if (!Number.isFinite(value)) throw new Error("Non-finite prepared expression value");
  return value;
}

/** Lower only the referenced numeric constants. No user code is executed. */
export function compilePreparedExpression(
  source: string,
  expression: string,
  symbols: Record<string, Token>,
): Token[] {
  const constants = new Map<string, Expression>();
  for (const statement of parse(source)) {
    const decl = statement.type === "ExportNamedDeclaration" ? statement.declaration : statement;
    if (decl?.type === "VariableDeclaration" && decl.kind === "const") {
      for (const binding of decl.declarations) {
        if (binding.id.type === "Identifier" && binding.init) constants.set(binding.id.name, binding.init);
      }
    }
    if (
      (decl?.type === "ImportDeclaration" && decl.specifiers.some((s) => s.local.name === "Math")) ||
      (decl?.type === "FunctionDeclaration" && decl.id?.name === "Math") ||
      (decl?.type === "ClassDeclaration" && decl.id?.name === "Math") ||
      (decl?.type === "TSEnumDeclaration" && decl.id.name === "Math") ||
      (decl?.type === "VariableDeclaration" && decl.declarations.some((d) => bindsMath(d.id)))
    ) {
      throw new Error("Shadowed Math is unsupported");
    }
  }
  const statements = parse(`(\n${expression}\n)`);
  const [root] = statements;
  if (statements.length !== 1 || root?.type !== "ExpressionStatement")
    throw new Error("Expected one expression");
  const active = new Set<string>();
  const output: Token[] = [];
  function emit(node: Expression): void {
    // Bound expansion even for acyclic chains of duplicated references.
    if (output.length >= 4096 || active.size > 128) throw new Error("Prepared expression too large");
    switch (node.type) {
      case "TSAsExpression":
      case "TSSatisfiesExpression":
      case "TSNonNullExpression":
      case "ParenthesizedExpression":
        return emit(node.expression);
      case "Literal":
        if (typeof node.value !== "number") break;
        output.push(finite(node.value));
        return;
      case "Identifier":
      case "MemberExpression": {
        const name = dottedName(node);
        if (Object.hasOwn(symbols, name)) {
          const token = symbols[name]!;
          if (typeof token === "string" && !variables.test(token))
            throw new Error("Invalid symbol: " + token);
          output.push(typeof token === "number" ? finite(token) : token);
          return;
        }
        if (name === "Math.PI") {
          output.push(Math.PI);
          return;
        }
        const value = constants.get(name);
        if (!value) throw new Error("Unknown prepared identifier: " + name);
        if (active.has(name)) throw new Error("Cyclic prepared constant: " + name);
        active.add(name);
        emit(value);
        active.delete(name);
        return;
      }
      case "UnaryExpression":
        if (node.operator !== "-") break;
        emit(node.argument);
        output.push("neg");
        return;
      case "BinaryExpression": {
        const op = operators.get(node.operator);
        if (!op || node.left.type === "PrivateIdentifier") break;
        emit(node.left);
        emit(node.right);
        output.push(op);
        return;
      }
      case "CallExpression": {
        const name = dottedName(node.callee);
        if (node.optional || !/^Math\.(?:round|abs|floor|ceil|sin|cos|pow|min|max)$/u.test(name)) break;
        const op = name.slice(5);
        const fold = op === "min" || op === "max";
        const args = node.arguments;
        if (fold ? !args.length : args.length !== (op === "pow" ? 2 : 1))
          throw new Error("Invalid arity: " + name);
        args.forEach((arg, i) => {
          if (arg.type === "SpreadElement") throw new Error("Unsupported spread argument");
          emit(arg);
          if (fold && i > 0) output.push(op);
        });
        if (!fold) output.push(op);
        return;
      }
    }
    throw new Error("Unsupported prepared expression: " + node.type);
  }
  emit(root.expression);
  return output;
}

export function evaluatePreparedExpression(expr: readonly Token[], values: Record<string, number>): number {
  const stack: number[] = [];
  function pop(): number {
    const n = stack.pop();
    if (n === undefined) throw new Error("Prepared expression stack underflow");
    return n;
  }
  for (const token of expr) {
    if (typeof token === "number") {
      stack.push(finite(token));
      continue;
    }
    const one = unary.get(token);
    const two = binary.get(token);
    if (one) stack.push(finite(one(pop())));
    else if (two) {
      const b = pop();
      stack.push(finite(two(pop(), b)));
    } else if (variables.test(token) && Object.hasOwn(values, token)) stack.push(finite(values[token]!));
    else throw new Error("Unknown prepared token: " + token);
  }
  if (stack.length !== 1) throw new Error("Invalid prepared expression stack");
  return pop();
}
