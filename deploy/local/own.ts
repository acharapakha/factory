// `factory.ts own secret <connector> <name>` stores a login for one of the user's own connectors.
// `factory.ts own accept <connector>` or `factory.ts own accept tool <name>` asks the user whether the factory may run it.

import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { fileSecretStore } from "../../packages/connectors/secrets-file/src/index.ts";
import { connectorCheckNotes } from "../../packages/contracts/src/words/index.ts";
import { acceptOwn, findOwnConnector, findOwnTool } from "../../packages/platform/own/src/index.ts";
import { SECRET_NAME } from "../../packages/ports/src/secret-store/index.ts";

/** A secret's name, narrower than the store allows. It can't leave its folder. */
const NAME = /^[a-z0-9][a-z0-9-]{0,127}$/;

type Terminal<T> = T & { readonly isTTY?: boolean };

/** Asks for one line, and shows what is typed only if `shown`. Undefined if the user stops instead. */
async function askLine(question: string, input: NodeJS.ReadableStream, output: NodeJS.WritableStream, shown: boolean) {
  const silent = new Writable({ write: (_chunk, _encoding, done) => done() });
  const lines = createInterface({
    input,
    output: shown ? output : silent,
    prompt: question,
    terminal: true,
    historySize: 0,
  });
  try {
    return await new Promise<string | undefined>((resolve) => {
      lines.once("line", resolve);
      lines.once("SIGINT", () => resolve(undefined));
      lines.once("close", () => resolve(undefined));
      // Only now: from here on the terminal shows nothing of what is typed or pasted, unless `shown`.
      if (shown) lines.prompt();
      else output.write(question);
    });
  } finally {
    lines.close();
    output.write("\n");
  }
}

const missing = (home: string) =>
  new Error(`There is no own connector of this name in ${join(home, "own/connectors")}.`);

/** Hide terminal controls without dropping any characters. */
const visible = (text: string) =>
  text.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, (code) => `\\u{${code.codePointAt(0)?.toString(16)}}`);

const plain = (text: string) => visible(text.trim().replace(/\s*\n\s*/g, " "));

/** Runs the suite of the connector's interface and returns its failures or passing report. */
async function failedCases(kind: string, folder: string): Promise<{ failed: string[]; report?: string }> {
  const script = join(import.meta.dirname, "../../packages/ports/scripts/check-connector.ts");
  const child = spawn(process.execPath, [script, kind, folder], {
    detached: true,
    env: {},
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8").on("data", (part) => (stdout = (stdout + part).slice(-1_000_000)));
  child.stderr.setEncoding("utf8").on("data", (part) => (stderr = (stderr + part).slice(-1_000_000)));
  // The checker starts the suite in its own child, so stop the whole group.
  const stop = () => {
    if (child.pid === undefined) return;
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
    }
  };
  const signals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
  for (const signal of signals) process.once(signal, stop);
  let late = false;
  const timer = setTimeout(() => {
    late = true;
    stop();
  }, 120_000);
  try {
    const [exit] = await once(child, "close");
    if (late) return { failed: ["It took more than 2 minutes and was stopped."] };
    // The locked checker discards both connector streams and writes its diagnostics to stderr.
    if (exit === 0) return { failed: [], report: stderr };
  } catch (error) {
    return { failed: [plain(String(error))] };
  } finally {
    clearTimeout(timer);
    for (const signal of signals) process.off(signal, stop);
  }
  const [, report = ""] = stdout.split("✖ failing tests:");
  const cases = Array.from(report.matchAll(/^✖ (.*?)(?: \([\d.]+ms\))?$/gm), ([, name = ""]) => name);
  return { failed: (cases.length ? cases : [stderr || "It ended without a result."]).map(plain) };
}

type RunGit = Parameters<typeof findOwnConnector>[3];

async function acceptConnector(
  git: RunGit,
  check: typeof failedCases,
  name: string,
  home: string,
  input: Terminal<NodeJS.ReadableStream>,
  output: Terminal<NodeJS.WritableStream>,
): Promise<string> {
  if (!input.isTTY || !output.isTTY) throw new Error("This command needs a terminal, so that only you can say yes.");
  const root = join(home, "own");
  const temporary = mkdtempSync(join(tmpdir(), "factory-own-check-"));
  // The checker compares the connector ID to the basename, and imports relative to its files.
  const copy = join(temporary, name);
  try {
    const found = await findOwnConnector(root, name, copy, git);
    if (!found) throw missing(home);
    const { connectorKind: kind, digest, why } = found;
    const folder = join(root, "connectors", name);
    if (!kind) {
      const manifest = join(copy, "connector.yaml");
      const declared = existsSync(manifest)
        ? /^kind:[ \t]*(\S+)[ \t]*$/m.exec(readFileSync(manifest, "utf8"))?.[1]
        : undefined;
      if (declared === "code-host") {
        throw new Error("You can check a code-host connector, but the factory cannot accept it yet.");
      }
      throw new Error(`${folder}/connector.yaml needs the line kind: work-source or kind: worker-runtime.`);
    }
    const { failed, report = "" } = await check(kind, copy);
    if (failed.length)
      throw new Error([`The check of ${name} failed, so it can't be accepted:`, ...failed].join("\n  "));
    const { gaps, skipped } = connectorCheckNotes(kind, report);
    const files = readdirSync(copy, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => relative(copy, join(entry.parentPath, entry.name)))
      .sort();
    const about = [
      `Connector: ${name}`,
      `Kind: ${kind}`,
      `Folder: ${folder}`,
      "Files:",
      ...files.map((file) => `  ${visible(file.trim() === file ? file : JSON.stringify(file))}`),
      ...(why ? [`Last change: ${plain(why)}`] : []),
      "It passed its check. Once accepted, it runs with your logins.",
      ...(gaps ? [plain(`This tool can't tell: ${gaps}.`)] : []),
      ...(skipped ? [plain(skipped)] : []),
      kind === "work-source"
        ? "A new tracker is available while the factory runs. A new version of a loaded tracker takes effect at the next start."
        : "This connector takes effect at the next start.",
    ];
    output.write(`${about.join("\n")}\n`);
    const answer = await askLine("Type yes to accept it: ", input, output, true);
    if (answer?.trim() !== "yes") throw new Error("There was no yes, so nothing was stored.");
    if (!(await acceptOwn(root, name, digest, "connector", git)))
      throw new Error("A file of the connector changed after the check, so nothing was stored.");
    return `Accepted the connector ${name}.`;
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

async function acceptTool(
  git: RunGit,
  name: string,
  home: string,
  input: Terminal<NodeJS.ReadableStream>,
  output: Terminal<NodeJS.WritableStream>,
): Promise<string> {
  if (!input.isTTY || !output.isTTY) throw new Error("This command needs a terminal, so that only you can say yes.");
  const root = join(home, "own");
  const tool = await findOwnTool(root, name, git);
  if (!tool) throw new Error("There is no own tool of this name to accept.");
  const about = [
    `Tool: ${tool.name}`,
    `Description: ${visible(tool.description)}`,
    `Command: ${visible(JSON.stringify(tool.command))}`,
    "Files:",
    ...tool.files.map((file) => `  ${visible(file.trim() === file ? file : JSON.stringify(file))}`),
  ];
  output.write(`${about.join("\n")}\n`);
  if ((await askLine("Type yes to accept it: ", input, output, true))?.trim() !== "yes")
    throw new Error("There was no yes, so nothing was stored.");
  if (!(await acceptOwn(root, name, tool.digest, "tool", git)))
    throw new Error("A file of the tool changed before acceptance, so nothing was stored.");
  return `Accepted the tool ${name}.`;
}

export async function ownCommand(
  args: readonly string[],
  home: string,
  input: Terminal<NodeJS.ReadableStream> = process.stdin,
  output: Terminal<NodeJS.WritableStream> = process.stdout,
  check: typeof failedCases = failedCases,
  git?: RunGit,
): Promise<string> {
  const [what, connector = "", name = ""] = args;
  if (what === "accept" && args.length === 2) return acceptConnector(git, check, connector, home, input, output);
  if (what === "accept" && connector === "tool" && args.length === 3) return acceptTool(git, name, home, input, output);
  // No message repeats what was given: somebody may have put the value there.
  if (what !== "secret" || args.length !== 3)
    throw new Error(
      "Usage: factory.ts own accept <connector>|accept tool <name>|secret <connector> <name>, and the yes or the value is asked for.",
    );
  const folder = join(home, "own/connectors", connector);
  // The connector is one part of the secret's name, so it can't leave its folder either.
  if (
    connector.includes("/") ||
    !SECRET_NAME.test(connector) ||
    !lstatSync(folder, { throwIfNoEntry: false })?.isDirectory()
  )
    throw missing(home);
  if (!NAME.test(name))
    throw new Error("A secret's name has only small letters, digits and hyphens, and starts with no hyphen.");
  if (!input.isTTY || !output.isTTY)
    throw new Error("This command needs a terminal, so that the value can be typed without being shown.");
  const secret = `own/${connector}/${name}`;
  const value = await askLine(`Value of ${secret} (not shown): `, input, output, false);
  if (value === undefined) throw new Error("Stopped, so nothing was stored.");
  if (!value) throw new Error("The value is empty, so nothing was stored.");
  const root = join(home, "secrets");
  const stored = await fileSecretStore({ root }).put(secret, value);
  if (!stored.ok) {
    const { error } = stored;
    const why = error.kind === "insecure" ? `${error.path} ${error.reason}` : "message" in error ? error.message : "";
    throw new Error(`The secret could not be stored in ${root}: ${error.kind} ${why}`);
  }
  return `Stored the secret ${secret}.`;
}
