import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  createReadStream,
  linkSync,
  lstatSync,
  mkdtempSync,
  readlinkSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { RELEASE_VERSION, recordReleaseVersion, releaseArchivePaths } from "../deploy/local/build.ts";

function within(root: string, path: string): boolean {
  const name = relative(root, path);
  return !isAbsolute(name) && name !== ".." && !name.startsWith(`..${sep}`);
}

function checkLinks(root: string, paths: string[]): void {
  const included = new Set(paths);
  for (const path of paths) {
    const file = join(root, path);
    if (!lstatSync(file).isSymbolicLink()) continue;
    const target = readlinkSync(file);
    const invalid = () => new Error(`Release link ${path} does not stay within the archived release.`);
    if (isAbsolute(target)) throw invalid();
    // Resolve each component before processing "..", which can cross a directory symlink.
    let current = dirname(file);
    for (const part of target.split(sep)) {
      try {
        // Keep separators and dot components so the filesystem checks directory traversal.
        current = realpathSync.native(`${current}${sep}${part}`);
      } catch {
        throw invalid();
      }
      if (!within(root, current) || (current !== root && !included.has(relative(root, current)))) throw invalid();
    }
  }
}

function tar(root: string, paths: string[], archive: string): void {
  execFileSync("tar", ["-czf", archive, "-C", root, "--no-recursion", "--null", "-T", "-"], {
    env: { PATH: process.env.PATH, COPYFILE_DISABLE: "1" },
    input: paths.map((path) => `./${path}\0`).join(""),
  });
}

/** Pack a staged release into an existing output directory. */
export async function packRelease(destination: string, version: string, output: string, create = tar): Promise<void> {
  if (!RELEASE_VERSION.test(version)) throw new Error("Invalid release version.");
  const root = realpathSync.native(destination);
  const folder = realpathSync.native(output);
  if (!statSync(folder).isDirectory()) throw new Error("The release output must be a directory.");
  if (within(root, folder)) throw new Error("The archive output must be outside the release folder.");

  const paths = releaseArchivePaths(root);
  checkLinks(root, paths);
  recordReleaseVersion(root, version);
  const name = `factory-${version}-${process.platform}-${process.arch}.tar.gz`;
  const temporary = mkdtempSync(join(folder, ".pack-release-"));
  try {
    const archive = join(temporary, name);
    create(root, paths, archive);
    const digest = createHash("sha256");
    for await (const chunk of createReadStream(archive)) digest.update(chunk);
    const checksum = `${name}.sha256`;
    writeFileSync(join(temporary, checksum), `${digest.digest("hex")}  ${name}\n`);

    const published = join(folder, name);
    linkSync(archive, published);
    try {
      linkSync(join(temporary, checksum), join(folder, checksum));
    } catch (error) {
      rmSync(published);
      throw error;
    }
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const [destination, version, output, ...extra] = process.argv.slice(2);
  if (!destination || !version || !output || extra.length > 0) {
    console.error("Usage: node scripts/pack-release.ts <release folder> <version> <output folder>");
    process.exitCode = 2;
  } else {
    try {
      await packRelease(destination, version, output);
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    }
  }
}
