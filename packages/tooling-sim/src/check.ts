// `sim check`: every machine file validates with the statechart tool, every generated table is
// fresh, no staged file waits for an owner that already exists, machine names are unique, and the
// text of machine files and scenarios is public-safe.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type Finding, staleness } from "./generate.ts";
import { statechart } from "./statechart.ts";
import { discover, relPath } from "./workspace.ts";

/**
 * Text that points into private planning material: design-document references (`A<n>`, `A<n>.md`),
 * section signs, and identifier tokens such as `XX-12`, `XX-Y-3` or `X01-Y02` (requirement, ticket
 * or review IDs). `SHA-256` and `UTF-8` are technical names, not identifiers.
 */
const PRIVATE_TEXT: readonly { readonly name: string; readonly pattern: RegExp }[] = [
  { name: "design document reference", pattern: /\bA\d{1,2}\b/g },
  { name: "section sign", pattern: /§/g },
  { name: "identifier", pattern: /\b(?!SHA-|UTF-)[A-Z]{1,4}(?:-[A-Z]{1,4})*-\d+[A-Z]?\b/g },
  { name: "identifier", pattern: /\b[A-Z]\d{2}-[A-Z]\d{2}\b/g },
];

export function privateText(text: string): string[] {
  const hits: string[] = [];
  for (const { name, pattern } of PRIVATE_TEXT) {
    for (const match of text.matchAll(pattern)) hits.push(`${name} "${match[0]}"`);
  }
  return [...new Set(hits)];
}

/** Every key and string value in a parsed JSON document. */
function decodedText(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(decodedText);
  if (typeof value === "object" && value !== null) {
    return Object.entries(value).flatMap(([key, v]) => [key, ...decodedText(v)]);
  }
  return [];
}

export interface CheckRun {
  readonly machines: number;
  readonly scenarios: number;
  readonly findings: readonly Finding[];
}

export async function check(root: string): Promise<CheckRun> {
  const ws = discover(root);
  const findings: Finding[] = [];

  const validations = await Promise.all(ws.machines.map((file) => statechart(["validate", file.path])));
  ws.machines.forEach((file, index) => {
    const run = validations[index];
    if (run !== undefined && run.code !== 0) {
      const detail = run.out.trim().split("\n").join("; ");
      findings.push({ file: file.rel, rule: "validate", detail });
    }
  });

  findings.push(...staleness(ws));

  const seen = new Map<string, string>();
  for (const file of ws.machines) {
    const first = seen.get(file.name);
    if (first === undefined) seen.set(file.name, file.rel);
    else findings.push({ file: file.rel, rule: "unique-name", detail: `"${file.name}" is also ${first}` });
  }

  for (const rel of ws.unplaced) {
    findings.push({ file: rel, rule: "staged-placement", detail: "a staged file goes in machines/<owner unit>/" });
  }
  for (const file of ws.machines) {
    if (file.owner === undefined) continue;
    const ownerDir = ["packages", "apps"]
      .map((area) => join(root, area, file.owner ?? ""))
      .find((dir) => existsSync(dir));
    if (ownerDir !== undefined) {
      const target = `${relPath(root, ownerDir)}/machines/${file.name}.machine.json`;
      findings.push({ file: file.rel, rule: "staged-placement", detail: `its owner exists; move it to ${target}` });
    }
  }

  const scanned = [
    ...ws.machines.map((file) => ({ path: file.path, kind: "machine-file" })),
    ...ws.scenarios.map((path) => ({ path, kind: "scenario-file" })),
  ];
  for (const { path, kind } of scanned) {
    const rel = relPath(root, path);
    let json: unknown;
    try {
      json = JSON.parse(readFileSync(path, "utf8"));
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      findings.push({ file: rel, rule: kind, detail: `not valid JSON, so its text cannot be checked: ${why}` });
      continue;
    }
    // Scan the decoded text, keys included, so an escaped reference reads as what it is.
    const hits = [...new Set(decodedText(json).flatMap(privateText))];
    if (hits.length > 0) findings.push({ file: rel, rule: "public-text", detail: `remove ${hits.join(", ")}` });
  }

  return { machines: ws.machines.length, scenarios: ws.scenarios.length, findings };
}
