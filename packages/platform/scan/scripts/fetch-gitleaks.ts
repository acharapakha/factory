// Puts the pinned gitleaks release for this platform in the cache folder and prints the
// binary's path. The archive and the binary are checked against the pinned SHA-256 values; the
// archive is unpacked in-process (no `tar` looked up on PATH); a link anywhere in the cache is
// refused. A verified archive already in the cache is reused, so a rerun needs no network.
//
//   node scripts/fetch-gitleaks.ts
//   PLATFORM_SCAN_CACHE=<absolute folder> node scripts/fetch-gitleaks.ts   (tests)

import { createHash } from "node:crypto";
import {
  closeSync,
  constants,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { isAbsolute, join, sep } from "node:path";
import { gunzipSync } from "node:zlib";
import { GITLEAKS, gitleaksTarget } from "../src/pin.ts";

const sha256 = (data: Uint8Array): string => createHash("sha256").update(data).digest("hex");

/** Fails on a link; returns whether the path exists as the kind asked for. */
function existsNoLink(path: string, kind: "file" | "folder"): boolean {
  let stat: ReturnType<typeof lstatSync>;
  try {
    stat = lstatSync(path);
  } catch {
    return false;
  }
  if (stat.isSymbolicLink()) throw new Error(`refusing a link in the gitleaks cache: ${path}`);
  if (kind === "file" ? !stat.isFile() : !stat.isDirectory()) throw new Error(`not a ${kind}: ${path}`);
  return true;
}

function readNoLink(path: string): Buffer {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    return readFileSync(fd);
  } finally {
    closeSync(fd);
  }
}

/** The one regular file named `name` at the top of a gzipped tar archive. */
function extract(archive: Uint8Array, name: string): Buffer {
  const tar = gunzipSync(archive, { maxOutputLength: 256 * 1024 * 1024 });
  for (let at = 0; at + 512 <= tar.length; ) {
    const header = tar.subarray(at, at + 512);
    if (header.every((byte) => byte === 0)) break;
    const field = (start: number, length: number): string =>
      header.toString("latin1", start, start + length).replace(/\0.*$/s, "");
    const size = Number.parseInt(field(124, 12).trim() || "0", 8);
    const type = field(156, 1);
    const path = `${field(345, 155)}${field(345, 155) === "" ? "" : "/"}${field(0, 100)}`;
    if (!Number.isSafeInteger(size) || size < 0 || at + 512 + size > tar.length) throw new Error("malformed archive");
    if (path === name && (type === "0" || type === "")) return Buffer.from(tar.subarray(at + 512, at + 512 + size));
    at += 512 + Math.ceil(size / 512) * 512;
  }
  throw new Error(`${name} not found in the archive`);
}

export async function fetchGitleaks(
  cache: string,
  download: (url: string, options: RequestInit) => Promise<Response> = fetch,
  makeDirectory: (path: string, options: { mode: number }) => void = mkdirSync,
): Promise<string> {
  const target = gitleaksTarget(process.platform, process.arch);
  if (target === undefined) throw new Error(`no pinned gitleaks for ${process.platform}-${process.arch}`);
  const pin = GITLEAKS.targets[target];

  if (!isAbsolute(cache)) throw new Error("PLATFORM_SCAN_CACHE must be absolute");
  let ancestor: string = sep;
  for (const component of cache.split(sep).slice(1, -1)) {
    if (!component || component === ".") continue;
    ancestor = join(ancestor, component);
    if (!existsNoLink(ancestor, "folder")) throw new Error(`missing cache ancestor: ${ancestor}`);
  }
  const folder = join(cache, `gitleaks-${GITLEAKS.version}`);
  const binary = join(folder, "gitleaks");
  const archivePath = join(folder, pin.archive);
  for (const path of [cache, folder]) {
    if (existsNoLink(path, "folder")) continue;
    try {
      makeDirectory(path, { mode: 0o700 });
    } catch (error) {
      // Another start may have made it since. Anything else in its place is refused here.
      if (!existsNoLink(path, "folder")) throw error;
    }
  }

  const hasArchive = existsNoLink(archivePath, "file");
  if (existsNoLink(binary, "file") && sha256(readNoLink(binary)) === pin.binarySha256) {
    return binary;
  }
  let archive = hasArchive ? readNoLink(archivePath) : undefined;
  if (archive === undefined || sha256(archive) !== pin.archiveSha256) {
    const url = `https://github.com/gitleaks/gitleaks/releases/download/v${GITLEAKS.version}/${pin.archive}`;
    const response = await download(url, { signal: AbortSignal.timeout(60_000) });
    if (!response.ok) throw new Error(`download failed: ${response.status} ${url}`);
    archive = Buffer.from(await response.arrayBuffer());
    if (sha256(archive) !== pin.archiveSha256) throw new Error(`archive checksum mismatch: ${pin.archive}`);
  }
  const extracted = extract(archive, "gitleaks");
  if (sha256(extracted) !== pin.binarySha256) throw new Error("binary checksum mismatch");
  // New files are written in a fresh folder, never through a link, then renamed into place.
  const work = mkdtempSync(join(folder, ".fetch-"));
  try {
    writeFileSync(join(work, "archive"), archive, { flag: "wx", mode: 0o600 });
    writeFileSync(join(work, "gitleaks"), extracted, { flag: "wx", mode: 0o755 });
    renameSync(join(work, "archive"), archivePath);
    renameSync(join(work, "gitleaks"), binary);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  return binary;
}

if (import.meta.main) {
  const cache = process.env.PLATFORM_SCAN_CACHE ?? join(import.meta.dirname, "..", ".cache");
  process.stdout.write(`${await fetchGitleaks(cache)}\n`);
}
