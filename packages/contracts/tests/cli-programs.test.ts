import { describe, expect, it } from "bun:test";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { standInFor } from "@acharapakha/factory-testkit-processes";
import { parse } from "acorn";
import { parsers } from "prettier/plugins/typescript";
import { runCli as run } from "./contracts-cli.ts";

const PACKAGE = resolve(import.meta.dirname, "..");

type Logical = { type: "LogicalExpression"; operator: string; left: unknown; right: unknown };
function isLogical(node: unknown): node is Logical {
  return typeof node === "object" && node !== null && "type" in node && node.type === "LogicalExpression";
}
function operands(node: unknown, operator: string): unknown[] {
  return isLogical(node) && node.operator === operator
    ? [...operands(node.left, operator), ...operands(node.right, operator)]
    : [node];
}

// Recognize the committed Biome spelling only when the generated syntax matches it.
function normalized(source: string, file: string): string {
  if (file.endsWith(".json")) return JSON.stringify(JSON.parse(source));
  const bindings: string[] = [];
  const body = source.replace(
    /^[ \t]*(import|export) (type )?\{([^}]+)\} from ("[^"]+");?/gm,
    (_, kind: string, type: string | undefined, names: string, from: string) => {
      for (const name of names
        .split(",")
        .map((name) => name.trim().replace(/\s+/g, " "))
        .filter(Boolean))
        bindings.push(`${kind} ${type ?? ""}${name} from ${from}`);
      return "";
    },
  );
  const ast = file.endsWith(".js")
    ? parse(body, { ecmaVersion: "latest", sourceType: "module" })
    : parsers.typescript.parse(body, { filepath: file } as Parameters<typeof parsers.typescript.parse>[1]);
  return JSON.stringify([bindings.sort(), ast], (key, value: unknown) => {
    if (["range", "loc", "start", "end", "raw", "__contentEnd", "tokens", "comments", "directive"].includes(key))
      return undefined;
    if (isLogical(value)) return { operator: value.operator, operands: operands(value, value.operator) };
    if (Array.isArray(value)) return value.filter((node: { type?: string } | null) => node?.type !== "EmptyStatement");
    if (key === "key" && typeof value === "object" && value !== null) {
      if ("type" in value && value.type === "Identifier" && "name" in value) return { property: value.name };
      if ("type" in value && value.type === "Literal" && "value" in value) return { property: value.value };
    }
    return value;
  });
}

function formatted(source: string, path: string): string {
  const committed = join(PACKAGE, path);
  if (!existsSync(committed)) return source;
  const expected = readFileSync(committed, "utf8");
  return normalized(source, path) === normalized(expected, path) ? expected : source;
}

describe("cli programs", () => {
  // Why: the gate must pass on the real package; a red clean tree would block every PR.
  it("check passes on this package with no findings, in text and in JSON", async () => {
    standInFor({
      [process.execPath]: ({ args, input }) => {
        expect(args.slice(1, 3)).toEqual(["check", "--write"]);
        const stdin = args.at(-1);
        if (!stdin) throw new Error("Missing Biome formatting target");
        if (stdin.startsWith("--stdin-file-path=")) {
          const path = stdin.slice("--stdin-file-path=".length);
          return { stdout: formatted(input, path) };
        }
        for (const entry of readdirSync(stdin, { recursive: true, withFileTypes: true })) {
          if (!entry.isFile()) continue;
          const path = join(entry.parentPath, entry.name);
          writeFileSync(path, formatted(readFileSync(path, "utf8"), join("generated", relative(stdin, path))));
        }
        return {};
      },
    });
    const text = await run(["check"]);
    expect(text.stderr).toBe("");
    expect(text.status, text.stdout).toBe(0);
    expect(
      text.stdout
        .trim()
        .split("\n")
        .every((line) => line.startsWith("http pending http/operations.yaml: ")),
    ).toBeTruthy();

    // Exercise clean JSON and pending notices without running the entire gate twice.
    const json = await run(["check", "--only", "http", "--json"]);
    expect(json.stderr).toBe(text.stdout);
    expect(json.status).toBe(0);
    expect(JSON.parse(json.stdout)).toStrictEqual({ findings: [] });
  }, 120_000);
});
