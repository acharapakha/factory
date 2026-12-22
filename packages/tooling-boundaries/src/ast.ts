import { parseSync } from "@swc/core";

/**
 * Small helpers over `@swc/core`'s AST, read as plain data: the checks walk nodes as
 * `unknown` and read fields by name, so a node shape they do not know is never trusted.
 */

/** File extensions the checks parse as JavaScript or TypeScript. */
export const PARSED = [".ts", ".mts", ".cts", ".tsx", ".js", ".mjs", ".cjs", ".jsx"] as const;

/** Parses a source file; the syntax follows its extension. Throws on a syntax error. */
export function parse(file: string, text: string): readonly unknown[] {
  const typescript = /\.[mc]?tsx?$/.test(file);
  const jsx = /x$/.test(file);
  const module = parseSync(
    text,
    typescript ? { syntax: "typescript", tsx: jsx } : { syntax: "ecmascript", jsx, importAttributes: true },
  );
  return module.body;
}

export const field = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;

export const typeOf = (node: unknown): unknown => field(node, "type");

/** The expression inside parentheses and TypeScript-only wrappers (`as`, `!`, `satisfies`, `<T>x`). */
export function unwrap(node: unknown): unknown {
  let current = node;
  for (;;) {
    const type = typeOf(current);
    if (
      type === "ParenthesisExpression" ||
      type === "TsAsExpression" ||
      type === "TsSatisfiesExpression" ||
      type === "TsNonNullExpression" ||
      type === "TsTypeAssertion" ||
      type === "TsConstAssertion"
    )
      current = field(current, "expression");
    else return current;
  }
}

/** The string an expression always evaluates to, when it is a literal (escapes decoded) or a plain template. */
export function stringValue(node: unknown): string | undefined {
  const expression = unwrap(node);
  const type = typeOf(expression);
  if (type === "StringLiteral") {
    const value = field(expression, "value");
    return typeof value === "string" ? value : undefined;
  }
  if (type === "TemplateLiteral") {
    const expressions = field(expression, "expressions");
    const quasis = field(expression, "quasis");
    if (Array.isArray(expressions) && expressions.length === 0 && Array.isArray(quasis) && quasis.length === 1) {
      const cooked = field(quasis[0], "cooked");
      return typeof cooked === "string" ? cooked : undefined;
    }
  }
  return undefined;
}

/** The name an identifier spells, or undefined. */
export function identifierName(node: unknown): string | undefined {
  if (typeOf(node) !== "Identifier") return undefined;
  const value = field(node, "value");
  return typeof value === "string" ? value : undefined;
}

/** The names a binding pattern declares. */
export function patternNames(pattern: unknown): string[] {
  const node = field(pattern, "pat") ?? pattern;
  switch (typeOf(node)) {
    case "Identifier":
      return [identifierName(node) ?? ""].filter((n) => n !== "");
    case "ArrayPattern": {
      const elements = field(node, "elements");
      return Array.isArray(elements) ? elements.flatMap(patternNames) : [];
    }
    case "ObjectPattern": {
      const properties = field(node, "properties");
      return Array.isArray(properties)
        ? properties.flatMap((p) =>
            typeOf(p) === "AssignmentPatternProperty"
              ? patternNames(field(p, "key"))
              : typeOf(p) === "KeyValuePatternProperty"
                ? patternNames(field(p, "value"))
                : patternNames(field(p, "argument")),
          )
        : [];
    }
    case "AssignmentPattern":
      return patternNames(field(node, "left"));
    case "RestElement":
      return patternNames(field(node, "argument"));
    default:
      return [];
  }
}
