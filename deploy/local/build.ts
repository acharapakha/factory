import { createHash, hash, randomBytes } from "node:crypto";
import { lstatSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { GITLEAKS } from "../../packages/platform/scan/src/pin.ts";
import { ask, PLAIN, pick } from "./command.ts";

const REPOSITORY = join(import.meta.dirname, "../..");
const COMMIT = /^[0-9a-f]{40}([0-9a-f]{24})?$/;
export const RELEASE_VERSION = /^[0-9A-Za-z][0-9A-Za-z.+-]*$/;
const stat = (file: string) => lstatSync(file, { throwIfNoEntry: false });

export const hasReleaseManifest = (root = REPOSITORY) => !stat(join(root, ".git")) && !!stat(join(root, "build.json"));

function contents(file: string, info = stat(file)) {
  if (info?.isFile()) return [info.mode & 0o100 ? "program" : "file", readFileSync(file)] as const;
  if (info?.isSymbolicLink()) return ["link", readlinkSync(file)] as const;
  return ["other", ""] as const;
}

// What a start or its owner puts into the folder. Compose's own answer is compared, so its settings count there.
const cache = `packages/platform/scan/.cache/gitleaks-${GITLEAKS.version}`;
const local = new Set([
  "deploy/local/.env", // Compose settings
  "deploy/local/overlay.yaml", // Their optional second file
  `${cache}/gitleaks`, // The scanner and its verified download
  ...Object.values(GITLEAKS.targets).map(({ archive }) => `${cache}/${archive}`),
  ".DS_Store", // Finder writes this name in any directory.
]);

function entries(root: string, folder: string) {
  return readdirSync(join(root, folder), { withFileTypes: true })
    .filter((entry) =>
      entry.isFile()
        ? !local.has(entry.name) && !local.has(join(folder, entry.name))
        : // An interrupted download leaves its folder behind. Nothing reads it again.
          !(folder === cache && entry.isDirectory() && entry.name.startsWith(".fetch-")),
    )
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

// pnpm records the installed versions in .pnpm/lock.yaml. Count the store entries and workspace links too. This finds
// another installation, not an edit within one: changed files, links between packages in the store and packages that
// were added below .pnpm/node_modules stay unseen.
function modulesDigest(root: string, folders: string[]) {
  const digest = createHash("sha256");
  function visit(folder: string) {
    digest.update(`folder\0${folder}\0`);
    for (const info of entries(root, folder)) {
      // pnpm notes here when it last looked, also at a plain `pnpm run`.
      if (info.name === ".pnpm-workspace-state-v1.json") continue;
      const path = join(folder, info.name);
      const file = join(root, path);
      const scope = basename(folder) === "node_modules" && info.name.startsWith("@");
      if (info.isSymbolicLink()) digest.update(`link\0${path}\0${readlinkSync(file)}\0`);
      else if (path === "node_modules/.pnpm/lock.yaml" && info.isFile())
        digest.update(`lock\0${hash("sha256", readFileSync(file))}\0`);
      else if (info.isDirectory() && (path === "node_modules/.pnpm" || scope)) visit(path);
      else digest.update(`${info.isDirectory() ? "directory" : "file"}\0${path}\0`);
    }
  }
  for (const folder of folders) visit(folder);
  return digest.digest("hex");
}

type Entry = { kind: "file" | "program" | "link"; digest: string };

/** Every file outside node_modules, and one digest for those. It opens only what it finds, never a path of build.json. */
function inventory(root: string) {
  const files = new Map<string, Entry>();
  const modules: string[] = [];
  function visit(folder: string) {
    for (const info of entries(root, folder)) {
      const path = join(folder, info.name);
      if (path === ".git" || path === "build.json") continue;
      if (info.isDirectory()) {
        if (info.name === "node_modules") modules.push(path);
        else visit(path);
        continue;
      }
      const [kind, content] = contents(join(root, path));
      if (kind === "other") throw new Error(`Unsupported release file ${path}.`);
      files.set(path, { kind, digest: hash("sha256", content) });
    }
  }
  visit("");
  return { files, modules: modulesDigest(root, modules.sort()) };
}

// Packaging reads dependency contents once. The runtime build check keeps its cheaper installation check.
function archiveInventory(root: string) {
  const paths: string[] = [];
  const digest = createHash("sha256");
  function visit(folder: string) {
    for (const info of entries(root, folder)) {
      const path = join(folder, info.name);
      if (path === ".git" || path === "build.json") continue;
      const file = join(root, path);
      const entry = lstatSync(file);
      const mode = entry.mode & 0o7777;
      paths.push(path);
      if (entry.isDirectory()) {
        digest.update(`${JSON.stringify([path, "directory", mode])}\n`);
        visit(path);
      } else {
        const [kind, content] = contents(file, entry);
        if (kind === "other") throw new Error(`Unsupported release file ${path}.`);
        digest.update(`${JSON.stringify([path, kind, mode, hash("sha256", content)])}\n`);
      }
    }
  }
  visit("");
  return { paths, archive: digest.digest("hex") };
}

/** Record the finished release, including its installed dependencies. */
export function writeBuild(root: string, commit: string) {
  if (!COMMIT.test(commit)) throw new Error("build.json needs a full commit.");
  const { files, modules } = inventory(root);
  const { archive } = archiveInventory(root);
  const build = { version: 2, commit, files: Object.fromEntries(files), modules, archive };
  writeFileSync(join(root, "build.json"), `${JSON.stringify(build, null, 2)}\n`, { flag: "wx" });
}

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const digest = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);

function manifest(file: string) {
  let value: unknown;
  try {
    if (!lstatSync(file).isFile()) throw new Error();
    value = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    throw new Error("Cannot read build.json as a regular JSON file.");
  }
  if (
    !record(value) ||
    !(
      (value.version === 1 && Object.keys(value).length === 4) ||
      (value.version === 2 &&
        digest(value.archive) &&
        (Object.keys(value).length === 5 ||
          (Object.keys(value).length === 6 &&
            typeof value.release === "string" &&
            RELEASE_VERSION.test(value.release))))
    ) ||
    typeof value.commit !== "string" ||
    !COMMIT.test(value.commit) ||
    !digest(value.modules) ||
    !record(value.files)
  )
    throw new Error("Unknown format in build.json.");
  const files = new Map<string, Entry>();
  for (const [path, entry] of Object.entries(value.files)) {
    if (
      path.includes("\0") ||
      path.split("/").some((part) => !part || part === "." || part === "..") ||
      !record(entry) ||
      Object.keys(entry).length !== 2 ||
      !digest(entry.digest) ||
      (entry.kind !== "file" && entry.kind !== "program" && entry.kind !== "link")
    )
      throw new Error(`Invalid entry in build.json: ${path}`);
    files.set(path, { kind: entry.kind, digest: entry.digest });
  }
  return {
    commit: value.commit,
    release: value.version === 2 && typeof value.release === "string" ? value.release : undefined,
    modules: value.modules,
    files,
    archive: value.version === 2 ? value.archive : undefined,
  };
}

function release(root: string, file: string) {
  const { commit, release: releaseVersion, files, modules, archive } = manifest(file);
  const actual = inventory(root);
  const paths = new Set([...files.keys(), ...actual.files.keys()]);
  for (const path of [...paths].sort()) {
    const expected = files.get(path);
    if (!expected) {
      if ([...files.keys()].some((name) => name.startsWith(`${path}/`)))
        throw new Error(`Release folder ${path} changed.`);
      throw new Error(`Release file ${path} was added.`);
    }
    const found = actual.files.get(path);
    if (!found) throw new Error(`Release file ${path} is missing.`);
    if (expected.kind !== found.kind || expected.digest !== found.digest)
      throw new Error(`Release file ${path} changed.`);
  }
  if (actual.modules !== modules) throw new Error("The release's node_modules changed.");
  return { commit, release: releaseVersion, archive };
}

/** Verify everything eligible to ship and return the explicit archive entries. */
export function releaseArchivePaths(root: string): string[] {
  if (stat(join(root, ".git"))) throw new Error("Cannot pack a Git checkout.");
  const { archive } = release(root, join(root, "build.json"));
  if (!archive) throw new Error("Restage the release to record its archive inventory in build.json.");
  const actual = archiveInventory(root);
  if (actual.archive !== archive) throw new Error("The release's archive contents changed.");
  return [...actual.paths, "build.json"];
}

/** Record the packaged version in a verified staged release manifest. */
export function recordReleaseVersion(root: string, releaseVersion: string): void {
  if (!RELEASE_VERSION.test(releaseVersion)) throw new Error("Invalid release version.");
  if (stat(join(root, ".git"))) throw new Error("Cannot pack a Git checkout.");
  const file = join(root, "build.json");
  const { commit, files, modules, archive } = manifest(file);
  if (!archive) throw new Error("Restage the release to record its archive inventory in build.json.");
  const build = { version: 2, release: releaseVersion, commit, files: Object.fromEntries(files), modules, archive };
  const temporary = `${file}.${randomBytes(8).toString("hex")}.new`;
  writeFileSync(temporary, `${JSON.stringify(build, null, 2)}\n`, { flag: "wx" });
  try {
    renameSync(temporary, file);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}

/** Verify an unpacked release and return its version and 12-character build ID. */
export function readInstalledRelease(repository = REPOSITORY): {
  readonly version: string;
  readonly commit: string;
  readonly build: string;
} {
  const manifestPath = join(repository, "build.json");
  if (stat(join(repository, ".git")) || !stat(manifestPath)) {
    throw new Error("This installation is not an unpacked release.");
  }
  const { commit, release: version } = release(repository, manifestPath);
  if (!version) throw new Error("This release has no version in build.json.");
  return { version, commit, build: commit.slice(0, 12) };
}

/** Git can find a parent checkout, so select the release before asking Git anything. */
export async function readBuild(env: NodeJS.ProcessEnv, repository = REPOSITORY, run: typeof ask = ask) {
  const manifestPath = join(repository, "build.json");
  const own = stat(join(repository, ".git"));
  if (!own && stat(manifestPath)) {
    const { commit, release: version } = release(repository, manifestPath);
    return { commit, build: commit.slice(0, 12), ...(version !== undefined && { release: version }) };
  }

  // A broken .git of its own must not lead to the repository above it.
  const settings = { ...pick(env, PLAIN), ...(own && { GIT_CEILING_DIRECTORIES: dirname(repository) }) };
  const git = (...args: string[]) => run("git", ["-C", repository, ...args], settings);
  const [head, changes] = [await git("rev-parse", "HEAD"), await git("diff", "HEAD")];
  // A name can begin with a space.
  const list = ["-C", repository, "ls-files", "--others", "--exclude-standard", "-z"];
  const added = await run("git", list, settings, true);
  if (head === undefined || changes === undefined || added === undefined) return undefined;
  const hash = createHash("sha256").update(changes);
  for (const name of added.split("\0").filter(Boolean)) {
    const [kind, content] = contents(join(repository, name));
    // With its length, so that no content can pass for the next file's name.
    hash.update(`\0${name}\0${kind}\0${content.length}\0`).update(content);
  }
  const build = `${head.slice(0, 12)}${changes || added ? `-${hash.digest("hex").slice(0, 12)}` : ""}`;
  return { commit: head, build };
}

/** Whether this build still stands here. An edited release is another build, not a failed look: say what differs. */
export async function sameBuild(
  env: NodeJS.ProcessEnv,
  expected: { readonly commit: string; readonly build: string },
  repository = REPOSITORY,
  run: typeof ask = ask,
) {
  try {
    const now = await readBuild(env, repository, run);
    return now?.commit === expected.commit && now.build === expected.build;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return false;
  }
}
