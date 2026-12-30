import { createHash } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { hasReleaseManifest } from "./build.ts";
import type { Program } from "./supervisor.ts";

const repository = join(import.meta.dirname, "../..");
const command = hasReleaseManifest(repository) ? "factory board" : "pnpm factory:board";
const install = `${command} install`;
const clientContract = join(repository, "packages/contracts/client-release.json");
const maxBytes = 128 * 1024 * 1024;
const stat = (path: string) => lstatSync(path, { throwIfNoEntry: false });
const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

class BoardProblem extends Error {}

function version(value: unknown): string {
  if (typeof value !== "string" || !/^(0|[1-9]\d{0,8})(\.(0|[1-9]\d{0,8})){2}$/.test(value))
    throw new Error("Expected a version such as 1.0.0.");
  return value;
}

function read(path: string, limit = maxBytes) {
  const info = lstatSync(path);
  if (!info.isFile() || info.nlink !== 1 || info.size > limit) throw new Error("Expected a regular board file.");
  return readFileSync(path);
}

function check(folder: string, expected?: string, file = clientContract) {
  if (!lstatSync(folder).isDirectory()) throw new Error("Expected a board folder.");
  const manifest = JSON.parse(read(join(folder, "factory-client.json"), 4096).toString());
  const board = version(manifest?.version);
  if (manifest.client !== "web" || manifest.program !== "main.js" || (expected && board !== expected))
    throw new Error("The board does not match its release.");
  // Checkouts before the first separate client release support the initial contract.
  const offered = stat(file) ? version(JSON.parse(read(file, 64 * 1024).toString()).version) : "1.0.0";
  const needed = version(manifest.contract);
  if (!Number.isSafeInteger(manifest.start)) throw new Error("Invalid board start version.");
  const problem =
    manifest.start !== 1
      ? `start ${manifest.start} and this factory supports start 1`
      : needed.split(".")[0] !== offered.split(".")[0] || needed.localeCompare(offered, "en", { numeric: true }) > 0
        ? `contract ${needed} and this factory has contract ${offered}`
        : undefined;
  const older = manifest.start < 1 || Number.parseInt(needed, 10) < Number.parseInt(offered, 10);
  if (problem) {
    const reason = `Board ${board} needs ${problem}`;
    throw new BoardProblem(`${reason}, so run ${install}${older ? "" : " with an earlier version"}.`, {
      cause: reason,
    });
  }
  const program = join(folder, "main.js");
  if (!read(program).length) throw new Error("The board program is empty.");
  return program;
}

/** Record the contents of the checked release. Never reuse a version folder just because its name matches. */
function contents(folder: string) {
  const entries: [string, string][] = [];
  let remaining = maxBytes;
  function visit(path: string) {
    for (const name of readdirSync(join(folder, path)).sort()) {
      const relative = join(path, name);
      if (relative === ".checked") continue;
      const file = join(folder, relative);
      const info = lstatSync(file);
      if (info.isDirectory()) visit(relative);
      else {
        remaining -= info.size;
        if (remaining < 0) throw new Error("The board is too large.");
        entries.push([relative, sha256(read(file))]);
      }
    }
  }
  visit("");
  return sha256(Buffer.from(JSON.stringify(entries)));
}

/** The digest recorded at the installation, or undefined when the folder is damaged or was changed since. */
function intact(folder: string) {
  try {
    if (!lstatSync(folder).isDirectory()) return undefined;
    const digest = read(join(folder, ".checked"), 64).toString();
    return digest === contents(folder) ? digest : undefined;
  } catch {
    return undefined;
  }
}

function location(home: string, create = false) {
  const clients = join(home, "clients");
  const web = join(clients, "web");
  for (const folder of [clients, web]) {
    if (create && !stat(folder)) mkdirSync(folder, { mode: 0o700 });
    const info = stat(folder);
    if (info && (!info.isDirectory() || info.uid !== process.getuid?.() || info.mode & 0o022))
      throw new Error("The board needs a private folder.");
  }
  return web;
}

function selection(web: string) {
  const current = join(web, "current");
  return stat(current) ? version(readlinkSync(current)) : undefined;
}

const newer = (tag: string, than: string | undefined) =>
  than === undefined || tag.localeCompare(than, "en", { numeric: true }) > 0;

export type Board = { program: string } | { problem: string };

/** Checks the installed board. Its path goes through `current`, so each start of the program takes the installed one. */
export function findBoard(home: string, { FACTORY_BOARD_APP }: NodeJS.ProcessEnv, contractFile?: string): Board {
  try {
    if (FACTORY_BOARD_APP) return { program: check(resolve(FACTORY_BOARD_APP), undefined, contractFile) };
    const web = location(home);
    const current = join(web, "current");
    if (!stat(current)) return { problem: `No board is installed, so run ${install} to get one.` };
    const selected = version(readlinkSync(current));
    const folder = join(web, selected);
    if (!intact(folder)) throw new Error("The board changed.");
    check(folder, selected, contractFile);
    return { program: join(current, "main.js") };
  } catch (error) {
    if (error instanceof BoardProblem) return { problem: error.message };
    return {
      problem: FACTORY_BOARD_APP
        ? "The factory cannot check the board in FACTORY_BOARD_APP, so check that folder."
        : `The factory cannot check the installed board, so run ${install}.`,
    };
  }
}

export async function boardLogin(
  home: string,
  env: NodeJS.ProcessEnv,
  login: (...args: string[]) => Promise<string>,
  contractFile?: string,
) {
  const board = findBoard(home, env, contractFile);
  if ("problem" in board) return { board, boardToken: "" };
  try {
    return { board, boardToken: await login("create", "factory-board", "--channel", "web") };
  } catch {
    return { board: { problem: "The factory could not make a board login, so the board is off." }, boardToken: "" };
  }
}

export function boardStatus(board: Board, port: number, off: readonly string[]) {
  if ("problem" in board) return board.problem;
  if (off.includes("board")) return "The board is off, for the reason above.";
  return `Board: http://factory.localhost:${port}. A new browser needs a code. Get one with: ${command}`;
}

export function boardProgram(board: Board, env: Program["env"], port: number): Program[] {
  if ("problem" in board) return [];
  return [
    {
      name: "board",
      command: [process.execPath, board.program],
      cwd: repository,
      env,
      ready: /^Board ready: /,
      aside: `To get it back, stop the factory and start it again. If a newly installed board does not start, install the earlier version first. If another program uses port ${port}, stop that first, and enter no code at the board's address until then.`,
    },
  ];
}

/** A gzip-compressed tar of ordinary files and directories. Never interpret links, extensions or file modes. */
function unpack(archive: Buffer, folder: string) {
  const tar = gunzipSync(archive, { maxOutputLength: maxBytes });
  const invalid = new Error("The board archive is incomplete or unsafe.");
  for (let at = 0; at + 512 <= tar.length; ) {
    const header = tar.subarray(at, at + 512);
    if (header.every((byte) => byte === 0)) {
      if (tar.length - at < 1024 || !tar.subarray(at).every((byte) => byte === 0)) throw invalid;
      return;
    }
    const field = (start: number, length: number) =>
      header.toString("latin1", start, start + length).split("\0")[0] ?? "";
    const octal = (start: number, length: number) => {
      const value = field(start, length).trim();
      if (!/^[0-7]+$/.test(value)) throw invalid;
      return Number.parseInt(value, 8);
    };
    const sum = header.reduce((total, byte, i) => total + (i >= 148 && i < 156 ? 32 : byte), 0);
    if (sum !== octal(148, 8)) throw invalid;
    const size = octal(124, 12);
    const type = field(156, 1);
    const prefix = field(345, 155);
    const path = (prefix ? `${prefix}/` : "") + field(0, 100);
    const name = path.replace(/^\.\//, "").replace(/\/$/, "");
    const directory = type === "5" && size === 0;
    if (!directory && type !== "0" && type !== "") throw invalid;
    at += 512;
    if (directory && path === "./") continue;
    if (at + size > tar.length || !name.split("/").every((part) => /^[\w-][\w.-]*$/.test(part))) throw invalid;
    const file = join(folder, name);
    mkdirSync(directory ? file : dirname(file), { recursive: true, mode: 0o700 });
    if (!directory) writeFileSync(file, tar.subarray(at, at + size), { flag: "wx", mode: 0o600 });
    at += Math.ceil(size / 512) * 512;
  }
  throw invalid;
}

/** Without a `limit` for all requests together, each one has a minute of its own. */
async function findRelease(requested?: string, limit?: AbortSignal) {
  const repo = "acharapakha/factory-web";
  const release = requested === undefined ? "latest" : `tags/v${version(requested)}`;
  const get = async (url: string) => {
    const response = await fetch(url, { signal: limit ?? AbortSignal.timeout(60_000) });
    if (!response.ok) throw new Error(`The board download failed (HTTP ${response.status}).`);
    return response;
  };
  const response = await get(`https://api.github.com/repos/${repo}/releases/${release}`);
  const data = (await response.json()) as { tag_name?: string; assets?: { name: string; digest: string }[] } | null;
  if (typeof data?.tag_name !== "string" || !Array.isArray(data.assets))
    throw new Error("GitHub's answer names no board release.");
  const tag = version(data.tag_name.slice(1));
  if (data.tag_name !== `v${tag}` || (requested && requested !== tag)) throw new Error("Unexpected board release.");
  const name = `factory-web-${tag}.tgz`;
  const asset = data.assets.find((entry) => entry.name === name);
  if (!asset || !/^sha256:[a-f0-9]{64}$/.test(asset.digest)) throw new Error("GitHub has no checksum for the board.");
  const download = async () => {
    const file = await get(`https://github.com/${repo}/releases/download/v${tag}/${name}`);
    if (!file.body) throw new Error("The board download is empty.");
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of file.body) {
      size += chunk.length;
      if (size > maxBytes) throw new Error("The board download is too large.");
      chunks.push(chunk);
    }
    const archive = Buffer.concat(chunks);
    if (`sha256:${sha256(archive)}` !== asset.digest) throw new Error("The board download failed its checksum.");
    return archive;
  };
  return { tag, download };
}

/**
 * Checks a downloaded release and makes it the installed one. With `onlyNewer` it leaves an installed version that is
 * the same or newer, and answers false.
 */
function place(home: string, tag: string, archive: Buffer, onlyNewer = false, contractFile?: string) {
  const web = location(home, true);
  const work = mkdtempSync(join(web, ".install-"));
  try {
    const folder = join(work, tag);
    mkdirSync(folder, { mode: 0o700 });
    unpack(archive, folder);
    check(folder, tag, contractFile);
    const digest = contents(folder);
    writeFileSync(join(folder, ".checked"), digest, { flag: "wx", mode: 0o600 });
    const target = join(web, tag);
    const existing = intact(target);
    if (existing && existing !== digest)
      throw new Error(`Board ${tag} in ${target} is intact but differs from the release, so it stays as it is.`);
    if (!existing) {
      // A damaged folder makes way for the checked one, and goes with the temporary folder.
      if (stat(target)) renameSync(target, join(work, "damaged"));
      renameSync(folder, target);
    }
    // Somebody may have installed another version while this one was downloaded.
    if (onlyNewer && !newer(tag, selection(web))) return false;
    const link = join(work, "current");
    symlinkSync(tag, link);
    renameSync(link, join(web, "current"));
    return true;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** `end` ends the board of a running factory, and says whether there was one. */
export async function installBoard(
  home: string,
  requested?: string,
  end?: () => Promise<boolean>,
  contractFile?: string,
) {
  const { tag, download } = await findRelease(requested);
  place(home, tag, await download(), false, contractFile);
  if (!(await end?.())) return `Board ${tag} is installed for the next start.`;
  return `Board ${tag} is installed. The running board was ended, for the factory to start the installed one.`;
}

/**
 * For a start: install the newest release only if it is newer than the installed one. It never fails the start, and
 * answers with the line to say, if there is one.
 */
export async function installNewestBoard(
  home: string,
  { FACTORY_BOARD_APP }: NodeJS.ProcessEnv,
  contractFile?: string,
) {
  // The start uses that build instead of an installed one.
  if (FACTORY_BOARD_APP) return undefined;
  try {
    const installed = selection(location(home));
    const { tag, download } = await findRelease(undefined, AbortSignal.timeout(30_000));
    if (!newer(tag, installed)) return undefined;
    return place(home, tag, await download(), true, contractFile) ? `Board ${tag} is installed.` : undefined;
  } catch (error) {
    // A release that doesn't fit is no reason to tell the owner to install another one.
    const why =
      error instanceof BoardProblem ? `${error.cause}.` : error instanceof Error ? error.message : String(error);
    return `The newest board was not installed: ${why.replace(/\s+/g, " ")}`;
  }
}
