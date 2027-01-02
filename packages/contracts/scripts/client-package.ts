import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { buildClient, CONTRACTS } from "./client-build.ts";
import { checkVersion, lastReleased, newestRelease, ReleaseFetchError, versionParts } from "./client-check.ts";

function pack(folder: string, scratch: string, out: string, version: string, log: (line: string) => void) {
  mkdirSync(out, { recursive: true });
  const cache = join(scratch, "npm-cache");
  const args = ["pack", "--offline", "--ignore-scripts", "--json", "--cache", cache, "--pack-destination", out];
  const [packed]: { filename: string }[] = JSON.parse(execFileSync("npm", args, { cwd: folder, encoding: "utf8" }));
  if (!packed) throw new Error("npm pack did not produce a tarball.");
  const archive = join(out, `factory-client-${version}.tgz`);
  renameSync(join(out, packed.filename), archive);
  log(archive);
}

export interface ClientPackageOptions {
  readonly contracts?: string;
  readonly build?: typeof buildClient;
  readonly pause?: number;
  readonly limit?: number;
  readonly extract?: Parameters<typeof lastReleased>[3];
  readonly env?: NodeJS.ProcessEnv;
  readonly log?: (line: string) => void;
}

export async function runClientPackage(
  args: readonly string[],
  {
    contracts = CONTRACTS,
    build = buildClient,
    pause = 3000,
    limit = 120_000,
    extract,
    env = process.env,
    log = console.log,
  }: ClientPackageOptions = {},
): Promise<void> {
  const [command, out, extra] = args;
  if (command === "released" && out === undefined)
    return log((await newestRelease(pause, undefined, env))?.version ?? "none");
  const packing = command === "build" && out !== undefined && extra === undefined;
  const allowUnfetched = command === "check" && out === "--allow-unfetched" && extra === undefined;
  if (!packing && !allowUnfetched && !(command === "check" && out === undefined))
    throw new Error("Usage: client-package build <output-folder> | check [--allow-unfetched] | released");
  const { version }: { version: string } = JSON.parse(readFileSync(join(contracts, "client-release.json"), "utf8"));
  versionParts(version);
  const scratch = mkdtempSync(join(tmpdir(), "factory-client-"));
  try {
    const folder = join(scratch, "package");
    await build(folder, scratch, version);
    if (packing) return pack(folder, scratch, resolve(out), version, log);
    const before = join(scratch, "released");
    mkdirSync(before);
    const releaseEnv = allowUnfetched ? { ...env, GH_TOKEN: undefined, CLIENT_ARCHIVE: undefined } : env;
    let released: string | undefined;
    try {
      released = await lastReleased(before, pause, limit, extract, releaseEnv);
    } catch (error) {
      if (!allowUnfetched || !(error instanceof ReleaseFetchError)) throw error;
      log(`Skipped client package comparison with the last release (${error.message}).`);
      return;
    }
    if (released) checkVersion(released, folder);
    log(released ? `Client version ${version} fits its changes.` : "No client package is released yet.");
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  await runClientPackage(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
