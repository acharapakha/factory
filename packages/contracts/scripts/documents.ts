// Generated documents: the JSON files other tools read (the AsyncAPI document, the MCP catalogue), each built
// from a catalogue file. `contracts generate` rewrites documents/, and the `freshness` check holds documents/ to
// exactly what the generator writes now. They live beside generated/, not in it, because the freshness check of
// generated/ is part of the pinned generator. Dev-only.

import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative } from "node:path";
import type { Finding } from "./checks.ts";

/** The folder the documents are written to, relative to the package root. */
export const DOCUMENTS = "documents";

/** A catalogue file and the documents built from it. */
export interface DocumentSource {
  /** The catalogue file, relative to the package root. */
  readonly source: string;
  /** The catalogue's findings, or (with none) every document it builds, keyed by path relative to the root. */
  readonly build: (root: string) => {
    readonly findings: readonly Finding[];
    readonly documents: ReadonlyMap<string, string>;
  };
}

function findUp(from: string, name: string): string {
  for (let dir = from; ; dir = dirname(dir)) {
    if (existsSync(join(dir, name))) return join(dir, name);
    if (dirname(dir) === dir) throw new Error(`no ${name} above ${from}`);
  }
}

/** A file's text as the repo's Biome formats it, so the committed file passes `biome ci`. */
export function formatText(input: string, file: string): string {
  const biome = createRequire(import.meta.url).resolve("@biomejs/biome/bin/biome");
  const config = findUp(import.meta.dirname, "biome.json");
  const format = () =>
    spawnSync(process.execPath, [biome, "check", "--write", "--config-path", config, `--stdin-file-path=${file}`], {
      input,
      encoding: "utf8",
      timeout: 10_000,
      // The compatibility baseline is larger than the default 1 MiB.
      maxBuffer: 64 * 1024 * 1024,
    });
  let r = format();
  // Now and then Biome waits forever for the end of its input. The same call then works.
  for (let retry = 0; retry < 2 && r.error && "code" in r.error && r.error.code === "ETIMEDOUT"; retry += 1)
    r = format();
  if (r.error !== undefined) throw new Error(`biome format failed on ${file}`, { cause: r.error });
  if (r.status !== 0) throw new Error(`biome format failed on ${file}: ${r.stderr || r.stdout}`);
  return r.stdout;
}

/** A JSON value as the repo's Biome formats it, so the committed file passes `biome ci`. */
export function formatJson(value: unknown, file: string): string {
  return formatText(JSON.stringify(value), file);
}

/** Every entry under documents/ (files, links, anything), relative to the package root. */
function present(root: string): string[] {
  const dir = join(root, DOCUMENTS);
  if (!existsSync(dir) && !isLink(dir)) return [];
  if (isLink(dir) || !lstatSync(dir).isDirectory()) return [DOCUMENTS];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => !e.isDirectory())
    .map((e) => relative(root, join(e.parentPath, e.name)).split("\\").join("/"))
    .sort();
}

function isLink(path: string): boolean {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}

/** The documents of every source whose catalogue exists, and the findings of those that cannot build. */
function buildAll(root: string, sources: readonly DocumentSource[], format: typeof formatText) {
  const documents = new Map<string, string>();
  const failed: { readonly source: string; readonly findings: readonly Finding[] }[] = [];
  for (const s of sources) {
    if (!existsSync(join(root, s.source))) continue;
    const r = s.build(root);
    if (r.findings.length > 0) failed.push({ source: s.source, findings: r.findings });
    for (const [path, content] of r.documents) documents.set(path, format(content, path));
  }
  return { documents, failed };
}

const REGENERATE =
  'Run "pnpm --filter @acharapakha/factory-contracts run generate"; never edit generated files by hand';

/**
 * The documents half of the `freshness` check: documents/ holds exactly the documents the catalogues build now.
 * A missing, edited or extra file is a finding; so is a catalogue that cannot build, since its documents then
 * cannot be checked.
 */
export function documentsFreshness(
  root: string,
  sources: readonly DocumentSource[],
  format: typeof formatText = formatText,
): Finding[] {
  const { documents, failed } = buildAll(root, sources, format);
  if (failed.length > 0) {
    return failed.map(({ source }) => ({
      check: "freshness",
      rule: "blocked",
      file: source,
      what: "the documents built from this catalogue cannot be generated while it has findings",
      fix: "Fix the catalogue's findings first",
    }));
  }
  const finding = (rule: string, file: string, what: string): Finding => ({
    check: "freshness",
    rule,
    file,
    what,
    fix: REGENERATE,
  });
  const out: Finding[] = [];
  const have = new Set(present(root));
  for (const [path, want] of documents) {
    if (!have.has(path)) out.push(finding("missing", path, "the generator writes this file but it is not committed"));
    else if (isLink(join(root, path)) || readFileSync(join(root, path), "utf8") !== want) {
      out.push(finding("stale", path, "this file differs from what the generator writes"));
    }
  }
  for (const path of have) {
    if (!documents.has(path)) out.push(finding("extra", path, "this file is not something the generator writes"));
  }
  return out;
}

/** `contracts generate` for documents/: replaces it with the documents the catalogues build; throws on findings. */
export function writeDocuments(
  root: string,
  sources: readonly DocumentSource[],
  format: typeof formatText = formatText,
): readonly string[] {
  const { documents, failed } = buildAll(root, sources, format);
  const findings = failed.flatMap((f) => f.findings);
  if (findings.length > 0) {
    throw new Error(findings.map((f) => `${f.check} ${f.rule} ${f.file}: ${f.what}. ${f.fix}`).join("\n"));
  }
  rmSync(join(root, DOCUMENTS), { recursive: true, force: true });
  for (const [path, content] of documents) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return [...documents.keys()];
}
