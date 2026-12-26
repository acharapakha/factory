// The installed program: which files it is, its version, its digest and what it says about the model. A pass of
// the check holds for exactly these.

import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, mkdtemp, readdir, realpath, rm, stat } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join } from "node:path";
import { pipeline } from "node:stream/promises";
import type { Digest } from "@acharapakha/factory-contracts";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
import { RuntimeFault } from "@acharapakha/factory-ports/worker-runtime";
import { isFields } from "./frames.ts";
import { runBriefly } from "./process.ts";
import { programEnvironment, type Settings, settingsDigest } from "./settings.ts";

export interface Program {
  /** The real file, so an update that moves the launcher's link can't change what a turn starts. */
  readonly path: string;
  readonly version: string;
  /** Covers the program and the helper programs beside it, which it starts by itself. */
  readonly digest: Digest;
  /** The start settings with this program's own words about the model. */
  readonly configDigest: Digest;
  /** The model list for a session: only our model, without the tools that the list would add. */
  readonly catalogue: string;
  /** The program's own instructions for the model. */
  readonly base: string;
}

const VERSION = /^codex-cli (\d+\.\d+\.\d+)\s*$/;
const HELPER = /^codex-[a-z-]+$/;

/** The program and its helpers. The one that runs the model's scripts is a file of its own. */
async function files(path: string): Promise<readonly string[]> {
  const folder = dirname(path);
  const helpers = (await readdir(folder)).filter((name) => HELPER.test(name)).sort();
  return [path, ...helpers.map((name) => join(folder, name))];
}

async function filesDigest(path: string, signal?: AbortSignal): Promise<Digest> {
  const whole = createHash("sha256");
  for (const file of await files(path)) {
    const hash = createHash("sha256");
    await pipeline(createReadStream(file), hash, { ...(signal && { signal }) });
    whole.update(`${basename(file)} ${hash.digest("hex")}\n`);
  }
  return `sha256:${whole.digest("hex")}`;
}

/**
 * Takes our model out of the program's own list and removes the tools that the list gives it, in ways that no
 * switch covers. A list of another form could bring tools in by a field that nobody knows, so it is refused.
 */
export function closeCatalogue(text: string, model: string, effort: string) {
  const refuse = (reason: string) => new RuntimeFault("adapter_incompatible", reason);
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

/**
 * Reads the files once more, directly before a start: an update may have replaced them since. Whoever swaps them
 * between this and the start acts as this user and could do anything the program can.
 */
export async function confirmProgram(program: Program, signal: AbortSignal): Promise<void> {
  let digest: Digest | undefined;
  try {
    digest = await filesDigest(program.path, signal);
  } catch {
    signal.throwIfAborted();
  }
  if (digest !== program.digest) throw new RuntimeFault("fatal", "program_changed");
}

/** Reads the program behind `launcher`. Unchanged files are hashed and asked for their model list once per process. */
export function programReader(launcher: string, settings: Settings, timeoutMs: number): () => Promise<Program> {
  let known: { readonly stamp: string; readonly program: Program } | undefined;

  /** What the program prints for a short command, in an empty home, so that no setting of the user has a say. */
  const ask = async (path: string, args: readonly string[]): Promise<string | undefined> => {
    const home = await mkdtemp(join(tmpdir(), "codex-ask-"));
    try {
      const env = { ...programEnvironment(process.env, home), HOME: home };
      const answer = await runBriefly({ path, args, env, cwd: home, input: "" }, timeoutMs);
      return answer?.code === 0 ? answer.output : undefined;
    } finally {
      await rm(home, { recursive: true, force: true, maxRetries: 3 });
    }
  };

  return async () => {
    if (!isAbsolute(launcher)) throw new RuntimeFault("fatal", "program_path_invalid");
    try {
      const path = await realpath(launcher);
      const stamp = async () => {
        const stats = await Promise.all((await files(path)).map((file) => stat(file, { bigint: true })));
        return [path, ...stats.flatMap(({ dev, ino, size, mtimeNs, ctimeNs }) => [dev, ino, size, mtimeNs, ctimeNs])]
          .map(String)
          .join(":");
      };
      const before = await stamp();
      // Asked each time: a small file that starts the real program stays the same when that one is updated.
      const version = VERSION.exec((await ask(path, ["--version"])) ?? "")?.[1];
      if (version === undefined) throw new RuntimeFault("adapter_incompatible", "program_version_unknown");
      if (known?.stamp === before && known.program.version === version) return known.program;
      const digest = await filesDigest(path);
      const list = (await ask(path, ["debug", "models", "--bundled"])) ?? "";
      const { catalogue, base } = closeCatalogue(list, settings.profile.model, settings.profile.effort);
      if ((await stamp()) !== before) throw new RuntimeFault("transient", "program_changing");
      const configDigest = settingsDigest(settings, digestBytes(Buffer.from(catalogue)));
      const program = Object.freeze({ path, version, digest, configDigest, catalogue, base });
      known = { stamp: before, program };
      return program;
    } catch (error) {
      if (error instanceof RuntimeFault) throw error;
      throw new RuntimeFault("fatal", "program_missing");
    }
  };
}

/**
 * Refuses a user account that the program can't work closed in. No switch keeps the user's own rules file out of
 * the model's instructions, so it must not be there. Only its name is looked for.
 */
export async function checkUser(program: Program, timeoutMs: number): Promise<void> {
  const home = process.env.HOME ?? homedir();
  for (const name of ["AGENTS.md", "AGENTS.override.md"]) {
    const missing = await lstat(join(home, ".codex", name)).then(
      () => false,
      (error: unknown) => error instanceof Error && "code" in error && error.code === "ENOENT",
    );
    if (!missing) throw new RuntimeFault("fatal", "user_rules_present");
  }
  const env = programEnvironment(process.env, tmpdir());
  const command = { path: program.path, args: ["login", "status"], env, cwd: "/", input: "" };
  const answer = await runBriefly(command, timeoutMs);
  if (answer === undefined) throw new RuntimeFault("transient", "login_status_timeout");
  const lines = `${answer.output}\n${answer.complaint}`.split("\n").map((line) => line.trim());
  if (lines.includes("Not logged in")) throw new RuntimeFault("auth", "login_missing");
  // An API key bills per token and is another kind of account.
  if (answer.code !== 0 || !lines.includes("Logged in using ChatGPT"))
    throw new RuntimeFault("auth", "account_kind_unsupported");
}
