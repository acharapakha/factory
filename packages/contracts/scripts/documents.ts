// Generated documents: the JSON files other tools read (the AsyncAPI document, the MCP catalogue), written
// by `contracts generate` into documents/ and kept fresh by the check that builds each one. They live beside
// generated/, not in it, because the freshness check of generated/ is part of the pinned generator. Dev-only.

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { Finding } from "./checks.ts";

/** The folder the documents are written to, relative to the package root. */
export const DOCUMENTS = "documents";

function findUp(from: string, name: string): string {
  for (let dir = from; ; dir = dirname(dir)) {
    if (existsSync(join(dir, name))) return join(dir, name);
    if (dirname(dir) === dir) throw new Error(`no ${name} above ${from}`);
  }
}

/** A JSON value as the repo's Biome formats it, so the committed file passes `biome ci`. */
export function formatJson(value: unknown, file: string): string {
  const biome = createRequire(import.meta.url).resolve("@biomejs/biome/bin/biome");
  const config = findUp(import.meta.dirname, "biome.json");
  const r = spawnSync(process.execPath, [biome, "format", "--config-path", config, `--stdin-file-path=${file}`], {
    input: JSON.stringify(value),
    encoding: "utf8",
  });
  if (r.status !== 0) throw new Error(`biome format failed on ${file}: ${r.stderr || r.stdout}`);
  return r.stdout;
}

/** Writes each document (path relative to the package root) under `root`. */
export function writeDocuments(root: string, documents: ReadonlyMap<string, string>): void {
  for (const [path, content] of documents) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
}

/** One finding per document that is not committed, or differs from what the generator writes now. */
export function staleDocuments(root: string, check: string, documents: ReadonlyMap<string, string>): Finding[] {
  const fix = 'Run "pnpm --filter @acharapakha/factory-contracts run generate"; never edit generated files by hand';
  return [...documents].flatMap(([path, want]): Finding[] => {
    const file = join(root, path);
    if (!existsSync(file)) {
      return [
        { check, rule: "missing", file: path, what: "the generator writes this file but it is not committed", fix },
      ];
    }
    if (readFileSync(file, "utf8") === want) return [];
    return [{ check, rule: "stale", file: path, what: "this file differs from what the generator writes", fix }];
  });
}
