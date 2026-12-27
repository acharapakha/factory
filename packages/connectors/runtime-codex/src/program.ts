// The installed program: which files it is, its version, its digest and what it says about the model. A pass of
// the check holds for exactly these.

import { createHash } from "node:crypto";
import { lstat, mkdtemp, readdir, stat } from "node:fs/promises";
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

/** Reads the program behind `launcher`. Unchanged files are hashed and asked for their model list once per process. */
export function programReader(
  launcher: string,
  settings: Settings,
  timeoutMs: number,
): (signal?: AbortSignal) => Promise<Program> {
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
    files,
    digest: filesDigest,
    version: async (path, signal) => versionOf(await ask(path, ["--version"], signal), VERSION),
    complete: async (program, signal) => {
      const list = await ask(program.path, ["debug", "models", "--bundled"], signal);
      const { catalogue, base } = closeCatalogue(list, settings.profile.model, settings.profile.effort);
      const configDigest = settingsDigest(settings, digestBytes(Buffer.from(catalogue)));
      return Object.freeze({ ...program, configDigest, catalogue, base });
    },
  });
}

const userHome = () => join(process.env.HOME ?? homedir(), ".codex");
const RULES = ["AGENTS.md", "AGENTS.override.md"];

/** Check only names. Even a link or an unreadable directory means we cannot rule out user settings. */
async function requireAbsent(home: string, names: readonly string[], reason: string): Promise<void> {
  for (const name of names) {
    const missing = await lstat(join(home, name)).then(
      () => false,
      (error: unknown) => error instanceof Error && "code" in error && error.code === "ENOENT",
    );
    if (!missing) throw new HostProblem("fatal", reason);
  }
}

/** No setting keeps these files out of the model's instructions. */
export const checkUserRules = () => requireAbsent(userHome(), RULES, "user_rules_present");

/** Unlike exec, app-server has no --ignore-user-config. Refuse settings in the program's own login directory. */
export async function quotaHome(): Promise<string> {
  const reason = "limits_need_user_settings";
  const home = await privateFolder(userHome()).catch(() => {
    throw new HostProblem("fatal", reason);
  });
  await requireAbsent(home, [...RULES, "config.toml", "hooks.json", "skills"], reason);
  return home;
}
