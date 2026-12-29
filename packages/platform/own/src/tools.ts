import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Ajv } from "ajv";
import { Ajv2020 } from "ajv/dist/2020.js";
import { parse } from "yaml";
import { acceptedOwn } from "./accept.ts";
import { filesDigest, type ListedOwn, readDiskFiles, withOwnListing } from "./store.ts";

const outputLimit = 256 * 1024;
const timeLimit = 60_000;

type Failure = "unaccepted" | "wrong_input" | "command_failed" | "output_limit" | "deadline";
type Outcome = { ok: true; value: { text: string } } | { ok: false; error: Failure };

const refused = (error: Failure): Outcome => ({ ok: false, error });

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function manifest(source: Buffer | undefined) {
  try {
    const data: unknown = parse(new TextDecoder("utf-8", { fatal: true }).decode(source ?? Buffer.alloc(0)), {
      maxAliasCount: 0,
    });
    if (!isRecord(data)) throw new Error();
    const { description, command, input } = data;
    if (
      typeof description !== "string" ||
      !description.trim() ||
      !Array.isArray(command) ||
      !command.every((part): part is string => typeof part === "string" && !part.includes("\0")) ||
      !command[0] ||
      (!isRecord(input) && typeof input !== "boolean")
    )
      throw new Error();
    const options = { strict: false, ownProperties: true, addUsedSchema: false };
    const ajv =
      isRecord(input) && input.$schema === "http://json-schema.org/draft-07/schema#"
        ? new Ajv(options)
        : new Ajv2020(options);
    return {
      description,
      command: [command[0], ...command.slice(1)] as [string, ...string[]],
      input,
      validate: ajv.compile(input),
    };
  } catch {
    throw new Error("The own tool needs a valid tool.yaml with a description, command array and input schema.");
  }
}

async function toolFiles(root: string, entry: ListedOwn) {
  const files = await readDiskFiles(join(root, "tools", entry.name), true);
  return files && filesDigest(files) === entry.digest ? files : undefined;
}

function readManifest(files: NonNullable<Awaited<ReturnType<typeof toolFiles>>>) {
  return manifest(files.find(({ path }) => path === "tool.yaml")?.bytes);
}

/** Describes the exact files the owner is being asked to approve. */
export async function findOwnTool(root: string, name: string) {
  return withOwnListing(root, async (entries) => {
    const entry = entries.find((entry) => entry.kind === "tool" && entry.name === name);
    if (!entry) return undefined;
    const files = await toolFiles(root, entry);
    if (!files) return undefined;
    const { description, command } = readManifest(files);
    return { ...entry, description, command, files: files.map(({ path }) => path).sort() };
  });
}

/** Gives the run only the name, description and schema of each currently approved tool. */
export async function readOwnToolText(root: string): Promise<string | undefined> {
  const { accepted } = await acceptedOwn(root, "tool");
  const tools: string[] = [];
  for (const entry of accepted) {
    const files = await toolFiles(root, entry);
    if (!files) continue;
    const { description, input } = readManifest(files);
    tools.push(JSON.stringify({ name: entry.name, description, input }));
  }
  return tools.length
    ? [
        "Call these own tools via own_tool with the listed name and an input object matching its schema.",
        ...tools,
      ].join("\n")
    : undefined;
}

function execute(cwd: string, [program, ...args]: [string, ...string[]], input: string, signal?: AbortSignal) {
  return new Promise<Outcome>((resolve) => {
    const child = spawn(program, args, {
      cwd,
      env: { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: process.env.HOME ?? "/nonexistent" },
      detached: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let failure: Failure | undefined;
    let size = 0;
    const stdout: Buffer[] = [];
    function killGroup() {
      if (child.pid === undefined) return;
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
      }
    }
    function stop(reason: Failure) {
      failure ??= reason;
      killGroup();
      child.stdout.destroy();
      child.stderr.destroy();
      child.stdin.destroy();
    }
    function keep(chunk: Buffer) {
      size += chunk.length;
      if (size > outputLimit) stop("output_limit");
      return !failure;
    }
    const abort = () => stop("deadline");
    const timer = setTimeout(abort, timeLimit);
    child.on("error", () => stop("command_failed"));
    child.once("exit", (code) => {
      if (code !== 0) stop("command_failed");
    });
    child.stdin.on("error", () => {});
    child.stdout.on("data", (chunk: Buffer) => {
      if (keep(chunk)) stdout.push(chunk);
    });
    child.stderr.on("data", keep);
    child.once("close", (code) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      killGroup();
      if (failure) resolve(refused(failure));
      else if (code !== 0) resolve(refused("command_failed"));
      else resolve({ ok: true, value: { text: Buffer.concat(stdout).toString("utf8") } });
    });
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
    else child.stdin.end(input);
  });
}

/** Checks the current approval on every call and runs a private copy of the exact approved bytes. */
export async function runOwnTool(
  root: string,
  { name, input }: { name: string; input: Record<string, unknown> },
  signal?: AbortSignal,
): Promise<Outcome> {
  const { accepted } = await acceptedOwn(root, "tool");
  const entry = accepted.find((entry) => entry.name === name);
  if (!entry) return refused("unaccepted");
  const files = await toolFiles(root, entry);
  if (!files) return refused("unaccepted");
  const { command, validate } = readManifest(files);
  if (!isRecord(input) || !validate(input)) return refused("wrong_input");
  if (signal?.aborted) return refused("deadline");
  const temporary = await mkdtemp(join(tmpdir(), "factory-own-tool-"));
  try {
    const cwd = join(temporary, name);
    for (const file of files) {
      const destination = join(cwd, file.path);
      await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
      await writeFile(destination, file.bytes, { mode: file.executable ? 0o700 : 0o600 });
    }
    if (signal?.aborted) return refused("deadline");
    return await execute(cwd, command, JSON.stringify(input), signal);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}
