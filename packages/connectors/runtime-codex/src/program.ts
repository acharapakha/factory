// The installed program: which files it is, its version, its digest and what it says about the model.

import { createHash } from "node:crypto";
import { mkdtemp, readdir, stat } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import type { Digest } from "@acharapakha/factory-contracts";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
import {
  confirmProgram as confirm,
  fileDigest,
  HostProblem,
  type Program as InstalledProgram,
  isFields,
  privateFolder,
  programEnvironment,
  programReader as readerOf,
  removeFolder,
  runBriefly,
  type Settings,
  versionOf,
} from "@acharapakha/factory-platform/host-program";
import { settingsDigest } from "./settings.ts";

/** Its digest covers the program and the helper programs beside it, which it starts by itself. */
export interface Program extends InstalledProgram {
  /** The start settings with this program's own words about the model. */
  readonly configDigest: Digest;
  /** The model list for a session: only our model, without the tools that the list would add. */
  readonly catalogue: string;
  /** The program's own instructions for the model. */
  readonly base: string;
}

const VERSION = /^codex-cli (\d+\.\d+\.\d+)\s*$/;
const HELPER = /^codex[-_][A-Za-z0-9._-]+$/;

/** The program and its helpers. The one that runs the model's scripts is a file of its own. */
async function files(path: string): Promise<readonly string[]> {
  const folder = dirname(path);
  const helpers: string[] = [];
  for (const name of (await readdir(folder)).filter((name) => HELPER.test(name)).sort())
    if ((await stat(join(folder, name))).isFile()) helpers.push(join(folder, name));
  return [...new Set([path, ...helpers])];
}

async function filesDigest(path: string, signal?: AbortSignal): Promise<Digest> {
  const whole = createHash("sha256");
  for (const file of await files(path))
    whole.update(`${basename(file)} ${(await fileDigest(file, signal)).slice("sha256:".length)}\n`);
  return `sha256:${whole.digest("hex")}`;
}

/**
 * Takes our model out of the program's own list and removes the tools that the list gives it, in ways that no
 * switch covers. A list of another form could bring tools in by a field that nobody knows, so it is refused.
 */
export function closeCatalogue(text: string, model: string, effort: string) {
  const refuse = (reason: string) => new HostProblem("adapter_incompatible", reason);
  let list: unknown;
  try {
    list = JSON.parse(text);
  } catch {
    throw refuse("model_list_unknown");
  }
  if (!isFields(list) || !Array.isArray(list.models)) throw refuse("model_list_unknown");
  const found = list.models.filter(isFields).filter((entry) => entry.slug === model);
  const entry = found[0];
  if (entry === undefined || found.length > 1) throw refuse("model_unknown");
  const { base_instructions: base, supported_reasoning_levels: levels } = entry;
  if (
    entry.tool_mode !== "code_mode_only" ||
    !("apply_patch_tool_type" in entry) ||
    !Array.isArray(entry.experimental_supported_tools) ||
    !Array.isArray(levels) ||
    typeof base !== "string"
  )
    throw refuse("model_list_unknown");
  if (!levels.some((level) => isFields(level) && level.effort === effort)) throw refuse("effort_unsupported");
  const closed = {
    ...entry,
    apply_patch_tool_type: null,
    experimental_supported_tools: [],
    input_modalities: ["text"],
    // Otherwise some models start on a faster tier that uses up the plan sooner.
    default_service_tier: null,
  };
  return { base, catalogue: JSON.stringify({ models: [closed] }) };
}

export const confirmProgram = (program: Program, signal: AbortSignal) => confirm(program, filesDigest, signal);

function bundledReader<P extends InstalledProgram>(
  launcher: string,
  timeoutMs: number,
  complete: (program: InstalledProgram, list: string) => P,
  programFiles = files,
) {
  /** What the program prints for a short command, in an empty home, so that no setting of the user has a say. */
  const ask = async (path: string, args: readonly string[], signal?: AbortSignal): Promise<string> => {
    const home = await mkdtemp(join(tmpdir(), "codex-ask-"));
    try {
      const env = { ...programEnvironment(process.env, home), HOME: home };
      return (await runBriefly({ path, args, env, cwd: home, input: "" }, timeoutMs, signal)) ?? "";
    } finally {
      await removeFolder({ root: home });
    }
  };
  return readerOf(launcher, {
    files: programFiles,
    digest: filesDigest,
    version: async (path, signal) => versionOf(await ask(path, ["--version"], signal), VERSION),
    complete: async (program, signal) =>
      complete(program, await ask(program.path, ["debug", "models", "--bundled"], signal)),
  });
}

export function reviewerProgram(launcher: string, timeoutMs: number, signal: AbortSignal) {
  // Discovery can select a program from PATH without an explicit choice of the owner.
  const trusted = async (path: string) => {
    const found = await files(path);
    for (const file of found) {
      const info = await stat(file);
      if (!info.isFile() || (info.uid !== 0 && info.uid !== process.getuid?.()) || (info.mode & 0o022) !== 0)
        throw new HostProblem("fatal", "program_path_invalid");
    }
    return found;
  };
  return bundledReader(launcher, timeoutMs, (program, list) => ({ ...program, list }), trusted)(signal);
}

export function reviewModel(text: string, recorded?: string) {
  const list: unknown = JSON.parse(text);
  if (!isFields(list) || !Array.isArray(list.models))
    throw new HostProblem("adapter_incompatible", "model_list_unknown");
  let best: { model: string; priority: number } | undefined;
  for (const entry of list.models) {
    if (!isFields(entry) || entry.visibility !== "list") continue;
    const { slug, priority } = entry;
    if (
      typeof slug !== "string" ||
      !/^[a-z][a-z0-9.-]{0,63}$/.test(slug) ||
      typeof priority !== "number" ||
      (recorded !== undefined && slug !== recorded) ||
      (best && priority >= best.priority)
    )
      continue;
    try {
      closeCatalogue(text, slug, "medium");
      best = { model: slug, priority };
    } catch {
      // A model that cannot run closed does not rule out the others.
    }
  }
  return best?.model;
}

/** The program with its own list of models, as text. */
export const modelList = (launcher: string, timeoutMs: number, signal: AbortSignal) =>
  bundledReader(launcher, timeoutMs, (program, list) => ({ ...program, list }))(signal);

/** The family's first model in the program's own order that it shows and that can run closed. */
export function newestOf(text: string, family: string, effort: string) {
  const list: unknown = JSON.parse(text);
  if (!isFields(list) || !Array.isArray(list.models))
    throw new HostProblem("adapter_incompatible", "model_list_unknown");
  const offered = list.models.flatMap((entry: unknown) => {
    if (!isFields(entry) || entry.visibility !== "list") return [];
    const { slug, priority, description } = entry;
    if (typeof slug !== "string" || typeof priority !== "number" || typeof description !== "string") return [];
    if (!/^[a-z][a-z0-9.-]{0,63}$/.test(slug) || !slug.endsWith(`-${family}`)) return [];
    try {
      closeCatalogue(text, slug, effort);
    } catch {
      return [];
    }
    return [{ model: slug, priority, description }];
  });
  const [first] = offered.sort((a, b) => a.priority - b.priority);
  return first && { model: first.model, description: first.description };
}

/** Reads the program behind `launcher`. Unchanged files are hashed and asked for their model list once per process. */
export function programReader(
  launcher: string,
  settings: Settings,
  timeoutMs: number,
): (signal?: AbortSignal) => Promise<Program> {
  return bundledReader(launcher, timeoutMs, (program, list) => {
    const { catalogue, base } = closeCatalogue(list, settings.profile.model, settings.profile.effort);
    const configDigest = settingsDigest(settings, digestBytes(Buffer.from(catalogue)));
    return Object.freeze({ ...program, configDigest, catalogue, base });
  });
}

const userHome = () => join(process.env.HOME ?? homedir(), ".codex");

/** A quota read starts no thread. Only the program needs to open files in its home. */
export async function quotaHome(): Promise<string> {
  return privateFolder(userHome()).catch(() => {
    throw new HostProblem("fatal", "limits_need_user_settings");
  });
}
