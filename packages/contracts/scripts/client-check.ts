import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";

const REPOSITORY = process.env.GITHUB_REPOSITORY ?? "acharapakha/factory";
const RAISE = "Raise the version in packages/contracts/client-release.json";
const VERSION = /^(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/;
type Vocabulary = typeof import("../src/words/en.json");

export function versionParts(version: string): [number, number, number] {
  if (!VERSION.test(version)) throw new Error(`Invalid client version: ${version}`);
  const [major = 0, minor = 0, patch = 0] = version.split(".").map(Number);
  return [major, minor, patch];
}

function compareVersions(a: string, b: string): number {
  const other = versionParts(b);
  return versionParts(a)
    .map((part, index) => part - (other[index] ?? 0))
    .reduce((first, next) => first || next);
}

/** What went wrong in one word. The whole text could hold the token. */
function reason(error: unknown): string {
  const { name, cause } = error instanceof Error ? error : new Error();
  return cause instanceof Error && "code" in cause ? String(cause.code) : name;
}

export class ReleaseFetchError extends Error {}

/**
 * Reads `url`. A lost connection, an error of the server or a refusal is tried again, four times in all and until `end`.
 * GitHub refuses for a moment when it gets many requests.
 */
async function download(url: string, headers: Record<string, string>, pause: number, end: AbortSignal) {
  for (let attempt = 1; ; attempt++) {
    let problem: string;
    let final = false;
    try {
      const response = await fetch(url, { headers, signal: AbortSignal.any([end, AbortSignal.timeout(30_000)]) });
      if (response.ok) return Buffer.from(await response.arrayBuffer());
      problem = `HTTP ${response.status}`;
      final = response.status < 500 && response.status !== 403 && response.status !== 429;
    } catch (error) {
      problem = reason(error);
    }
    if (final || end.aborted || attempt === 4)
      throw new ReleaseFetchError(`Cannot read the last client release: ${problem} from ${url}`);
    if (pause > 0) await sleep(pause * attempt);
  }
}

interface Release {
  readonly tag_name: string;
  readonly draft: boolean;
  readonly assets: readonly { readonly name: string; readonly digest: string | null }[];
}

/** The version released last, and its release. Undefined before the first one. */
export async function newestRelease(
  pause = 3000,
  end = AbortSignal.timeout(60_000),
  env: NodeJS.ProcessEnv = process.env,
) {
  const token = env.GH_TOKEN;
  const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  const releases: Release[] = [];
  for (let page = 1; releases.length === (page - 1) * 100; page++) {
    const url = `https://api.github.com/repos/${REPOSITORY}/releases?per_page=100&page=${page}`;
    releases.push(...(JSON.parse((await download(url, headers, pause, end)).toString()) as Release[]));
  }
  const version = releases
    .filter(({ tag_name, draft }) => !draft && tag_name.startsWith("client-v"))
    .map(({ tag_name }) => tag_name.slice("client-v".length))
    .filter((name) => VERSION.test(name))
    .sort(compareVersions)
    .at(-1);
  const release = releases.find(({ tag_name, draft }) => !draft && tag_name === `client-v${version}`);
  return version && release ? { version, release } : undefined;
}

/**
 * The package released last, unpacked into the empty `folder`. Undefined before the first release. CI names a file in
 * CLIENT_ARCHIVE that it keeps for the next runs. Kept or downloaded, it has to match the checksum of the release.
 */
export async function lastReleased(
  folder: string,
  pause = 3000,
  limit = 120_000,
  extract: (file: string, folder: string) => void | Promise<void> = (file, folder) => {
    execFileSync("tar", ["-xzf", file, "-C", folder]);
  },
  env: NodeJS.ProcessEnv = process.env,
): Promise<string | undefined> {
  // For all requests together. The job in CI has five minutes.
  const end = AbortSignal.timeout(limit);
  const newest = await newestRelease(pause, end, env);
  if (!newest) return undefined;
  const name = `factory-client-${newest.version}.tgz`;
  const digest = newest.release.assets.find((asset) => asset.name === name)?.digest;
  const { CLIENT_ARCHIVE: kept } = env;
  const fits = (data: Buffer) => `sha256:${createHash("sha256").update(data).digest("hex")}` === digest;
  let file = kept && existsSync(kept) ? readFileSync(kept) : undefined;
  if (!file || !fits(file)) {
    const url = `https://github.com/${REPOSITORY}/releases/download/client-v${newest.version}/${name}`;
    file = await download(url, {}, pause, end);
    if (!fits(file)) throw new Error(`The checksum of ${name} is not the one of its release.`);
    if (kept) writeFileSync(kept, file);
  }
  writeFileSync(join(folder, name), file);
  await extract(join(folder, name), folder);
  return join(folder, "package");
}

/** Every text by its path, such as reasons.timeout. */
function texts(value: unknown, path: string, found = new Map<string, string>()): Map<string, string> {
  if (typeof value === "string") found.set(path, value);
  else for (const [key, inner] of Object.entries(value ?? {})) texts(inner, `${path}.${key}`, found);
  return found;
}

const placeholders = (text: string): readonly string[] => text.match(/\{\w+\}/g) ?? [];

/** The HTTP document without its explanations. The order of a list or of keys says nothing. */
function httpShape(node: unknown): unknown {
  if (Array.isArray(node)) return node.map((item) => JSON.stringify(httpShape(item))).sort();
  if (typeof node !== "object" || node === null) return node;
  // A field that has one of these names holds a schema, not a text or a list.
  const explains = ([key, value]: [string, unknown]) =>
    (/^(title|summary|description|\$comment)$/.test(key) && typeof value === "string") ||
    (key === "examples" && Array.isArray(value));
  return Object.fromEntries(
    Object.entries(node)
      .filter((entry) => !explains(entry))
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, value]) => [key, httpShape(value)]),
  );
}

const read = (folder: string, path: string) => JSON.parse(readFileSync(join(folder, path), "utf8"));

function readWords(folder: string) {
  const words: Vocabulary = read(folder, "words/words.json");
  const prefixes = Object.fromEntries(words.prefixes.map(({ start, text }) => [start, text]));
  return texts({ ...words, prefixes }, "words");
}

function contents(folder: string) {
  const files = readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(folder.length + 1))
    .filter((path) => path !== "package.json");
  const { version: _, ...manifest } = read(folder, "package.json");
  return { manifest, files: new Map(files.map((path) => [path, readFileSync(join(folder, path), "utf8")])) };
}

/** Holds the version of a built package against what changed since the release before it. */
export function checkVersion(released: string, built: string): void {
  const before: string = read(released, "package.json").version;
  const version: string = read(built, "package.json").version;
  const order = compareVersions(version, before);
  if (order < 0) throw new Error(`Client version ${version} is behind the released ${before}. ${RAISE}.`);
  if (order === 0 && !isDeepStrictEqual(contents(released), contents(built)))
    throw new Error(`The client package changed since its release ${before}. ${RAISE}.`);
  const [major, minor] = versionParts(version);
  const [oldMajor, oldMinor] = versionParts(before);
  if (major !== oldMajor) return;
  const words = readWords(built);
  const oldWords = readWords(released);
  for (const [path, old] of oldWords) {
    const now = words.get(path);
    const lost = now === undefined ? path : placeholders(old).find((name) => !placeholders(now).includes(name));
    if (lost)
      throw new Error(
        `${path}: ${lost} is lost since the release ${before}. Restore it, or ${RAISE.toLowerCase()} to a new major version.`,
      );
  }
  if (minor !== oldMinor) return;
  const http = "http/openapi.public.v1.json";
  const added =
    [...words.keys()].find((path) => !oldWords.has(path)) ??
    (isDeepStrictEqual(httpShape(read(released, http)), httpShape(read(built, http))) ? undefined : http);
  if (added) throw new Error(`New since the release ${before}: ${added}. ${RAISE} to ${major}.${minor + 1}.0.`);
}
