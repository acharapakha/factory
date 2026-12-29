import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { buildClient, CONTRACTS } from "./client-build.ts";
import { checkVersion, lastReleased, newestRelease, versionParts } from "./client-check.ts";

function pack(folder: string, scratch: string, out: string, version: string) {
  mkdirSync(out, { recursive: true });
  const cache = join(scratch, "npm-cache");
  const args = ["pack", "--offline", "--ignore-scripts", "--json", "--cache", cache, "--pack-destination", out];
  const [packed]: { filename: string }[] = JSON.parse(execFileSync("npm", args, { cwd: folder, encoding: "utf8" }));
  if (!packed) throw new Error("npm pack did not produce a tarball.");
  const archive = join(out, `factory-client-${version}.tgz`);
  renameSync(join(out, packed.filename), archive);
  console.log(archive);
}

async function main([command, out, extra]: string[]) {
  if (command === "released" && out === undefined) return console.log((await newestRelease())?.version ?? "none");
  const packing = command === "build" && out !== undefined && extra === undefined;
  if (!packing && !(command === "check" && out === undefined))
    throw new Error("Usage: client-package build <output-folder> | check | released");
  const { version }: { version: string } = JSON.parse(readFileSync(join(CONTRACTS, "client-release.json"), "utf8"));
  versionParts(version);
  const scratch = mkdtempSync(join(tmpdir(), "factory-client-"));
  try {
    const folder = join(scratch, "package");
    await buildClient(folder, scratch, version);
    if (packing) return pack(folder, scratch, resolve(out), version);
    const before = join(scratch, "released");
    mkdirSync(before);
    const released = await lastReleased(before);
    if (released) checkVersion(released, folder);
    console.log(released ? `Client version ${version} fits its changes.` : "No client package is released yet.");
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

await main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
