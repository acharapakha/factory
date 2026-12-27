import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";

const REPOSITORY = "acharapakha/factory";
const RAISE = "Raise the version in packages/contracts/client-release.json";
const VERSION = /^(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/;
type Vocabulary = typeof import("../src/words/en.json");
type Fields = Record<string, unknown>;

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

/** The package released last, unpacked into the empty `folder`. Undefined before the first release. */
export async function lastReleased(folder: string): Promise<string | undefined> {
  const get = async (url: string, headers: Record<string, string> = {}) => {
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(60_000) });
    if (!response.ok) throw new Error(`Cannot read the last client release: HTTP ${response.status} from ${url}`);
    return response;
  };
  const token = process.env.GH_TOKEN;
  const tags = `https://api.github.com/repos/${REPOSITORY}/git/matching-refs/tags/client-v`;
  const refs = (await (await get(tags, token ? { authorization: `Bearer ${token}` } : {})).json()) as { ref: string }[];
  const version = refs
    .map(({ ref }) => ref.slice("refs/tags/client-v".length))
    .filter((name) => VERSION.test(name))
    .sort(compareVersions)
    .at(-1);
  if (version === undefined) return undefined;
  const name = `factory-client-${version}.tgz`;
  const file = await get(`https://github.com/${REPOSITORY}/releases/download/client-v${version}/${name}`);
  writeFileSync(join(folder, name), Buffer.from(await file.arrayBuffer()));
  execFileSync("tar", ["-xzf", join(folder, name), "-C", folder]);
  return join(folder, "package");
}

function lostWords(old: unknown, now: unknown, path = "words"): string | undefined {
  if (typeof old === "string" && typeof now === "string") {
    const placeholders = (text: string): readonly string[] => text.match(/\{[a-zA-Z][a-zA-Z0-9_]*\}/g) ?? [];
    const lost = placeholders(old).find((name) => !placeholders(now).includes(name));
    return lost && `${path} lost ${lost}`;
  }
  if (typeof old !== "object" || typeof now !== "object" || !old || !now)
    return typeof old === typeof now ? undefined : `${path} changed its type`;
  for (const [key, value] of Object.entries(old)) {
    const lost = Object.hasOwn(now, key)
      ? lostWords(value, (now as Fields)[key], `${path}.${key}`)
      : `${path} lost ${key}`;
    if (lost) return lost;
  }
  return undefined;
}

/** The first key or listed value that `old` doesn't have. */
function addition(old: unknown, now: unknown, path: string): string | undefined {
  if (typeof old !== "object" || typeof now !== "object" || !old || !now) return undefined;
  for (const [key, value] of Object.entries(now)) {
    if (Array.isArray(old) && typeof value !== "object") {
      if (!old.includes(value)) return `${path}: ${value}`;
    } else if (!Object.hasOwn(old, key)) return `${path}.${key}`;
    const inner = addition((old as Fields)[key], value, `${path}.${key}`);
    if (inner) return inner;
  }
  return undefined;
}

const read = (folder: string, path: string) => JSON.parse(readFileSync(join(folder, path), "utf8"));

function readWords(folder: string) {
  const words: Vocabulary = read(folder, "words/words.json");
  return { ...words, prefixes: Object.fromEntries(words.prefixes.map(({ start, text }) => [start, text])) };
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
  const lost = lostWords(oldWords, words);
  if (lost) throw new Error(`${lost} since the release ${before}. That needs a new major.`);
  const http = "http/openapi.public.v1.json";
  const added =
    addition(oldWords, words, "words") ?? addition(read(released, http), read(built, http), "the HTTP document");
  if (added && minor === oldMinor)
    throw new Error(`New since the release ${before}: ${added}. ${RAISE} to ${major}.${minor + 1}.0.`);
}
