import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { buildClient, CONTRACTS, ROOT, WORDS } from "./client-build.ts";

const RELEASE = "client-release.json";
const MANIFEST = join(CONTRACTS, RELEASE);
const BUMP = "Run pnpm --filter @acharapakha/factory-contracts client-package version <new-version>.";
type Release = { readonly version: string; readonly digest: string };
type Vocabulary = typeof import("../src/words/en.json");

function versionParts(version: string): bigint[] {
  if (!/^(?:0|[1-9][0-9]*)(?:\.(?:0|[1-9][0-9]*)){2}$/.test(version))
    throw new Error(`Invalid client version: ${version}`);
  return version.split(".").map(BigInt);
}

function git(...args: string[]): string {
  return execFileSync("git", args, { cwd: ROOT, encoding: "utf8" });
}

function compareWords(old: unknown, current: unknown, path = "words"): void {
  if (typeof old === "string" && typeof current === "string") {
    const placeholders = new Set(current.match(/\{[a-zA-Z][a-zA-Z0-9_]*\}/g));
    for (const placeholder of old.match(/\{[a-zA-Z][a-zA-Z0-9_]*\}/g) ?? []) {
      if (!placeholders.has(placeholder)) throw new Error(`${path} lost placeholder ${placeholder}.`);
    }
  } else if (old && typeof old === "object" && current && typeof current === "object") {
    for (const [key, value] of Object.entries(old)) {
      if (!Object.hasOwn(current, key)) throw new Error(`${path} lost word key ${key}.`);
      compareWords(value, (current as Record<string, unknown>)[key], `${path}.${key}`);
    }
  } else {
    throw new Error(`${path} changed its value type.`);
  }
}

function keyedWords(words: Vocabulary) {
  return { ...words, prefixes: Object.fromEntries(words.prefixes.map(({ start, text }) => [start, text])) };
}

function checkBase(base: string, release: Release) {
  const commit = git("rev-parse", "--verify", "--end-of-options", `${base}^{commit}`).trim();
  const path = `packages/contracts/${RELEASE}`;
  if (!git("ls-tree", commit, "--", path)) return;
  const previous: Release = JSON.parse(git("show", `${commit}:${path}`));
  const parts = versionParts(release.version);
  const oldParts = versionParts(previous.version);
  const changed = parts.findIndex((part, index) => part !== oldParts[index]);
  if (changed !== -1 && (parts[changed] ?? 0n) < (oldParts[changed] ?? 0n))
    throw new Error(`Client version went backwards from ${previous.version} to ${release.version}. ${BUMP}`);
  if (changed === -1 && release.digest !== previous.digest)
    throw new Error(`Client package changed at version ${release.version}. ${BUMP}`);
  if (parts[0] === oldParts[0]) {
    const old: Vocabulary = JSON.parse(git("show", `${commit}:packages/contracts/${WORDS}`));
    const current: Vocabulary = JSON.parse(readFileSync(join(CONTRACTS, WORDS), "utf8"));
    compareWords(keyedWords(old), keyedWords(current));
  }
}

async function main(args: string[]) {
  const [command, arg, base, extra] = args;
  const versioning = command === "version" && arg !== undefined && base === undefined;
  const packing = command === "build" && arg !== undefined && base === undefined;
  const checking = command === "check" && arg === "--base" && base !== undefined && extra === undefined;
  if (!versioning && !packing && !checking)
    throw new Error("Usage: client-package build <output-folder> | check --base <ref> | version <version>");

  const saved: Release | undefined = versioning ? undefined : JSON.parse(readFileSync(MANIFEST, "utf8"));
  const version = saved?.version ?? arg;
  versionParts(version);
  const scratch = mkdtempSync(join(tmpdir(), "factory-client-"));
  try {
    const folder = join(scratch, "package");
    const release = { version, digest: await buildClient(folder, scratch, version) };
    if (versioning) {
      // A branch may correct its own version until it is on main.
      checkBase(git("merge-base", "HEAD", "origin/main").trim(), release);
      writeFileSync(MANIFEST, `${JSON.stringify(release, null, 2)}\n`);
      return;
    }
    if (checking) checkBase(base, release);
    if (release.digest !== saved?.digest) throw new Error(`Client package content does not match ${RELEASE}. ${BUMP}`);
    if (packing) {
      const out = resolve(arg);
      mkdirSync(out, { recursive: true });
      const [packed]: { filename: string }[] = JSON.parse(
        execFileSync(
          "npm",
          [
            "pack",
            "--offline",
            "--ignore-scripts",
            "--json",
            "--cache",
            join(scratch, "npm-cache"),
            "--pack-destination",
            out,
          ],
          { cwd: folder, encoding: "utf8" },
        ),
      );
      if (!packed) throw new Error("npm pack did not produce a tarball.");
      const archive = join(out, `factory-client-${version}.tgz`);
      renameSync(join(out, packed.filename), archive);
      console.log(archive);
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

await main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
