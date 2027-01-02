#!/usr/bin/env node

import { realpathSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Verb } from "../../apps/cli/src/registry.ts";
import { factoryRegistry } from "../../apps/cli/src/verbs.ts";
import { readInstalledRelease } from "./build.ts";

const launcherHelp: readonly (readonly [string, string])[] = [
  [
    "mcp",
    "Serve local ticket tools with factory mcp, or connect a client with factory mcp connect <claude|codex|config> <name> [--takeover].",
  ],
  ["up", "Start the factory on this machine and stop it on Ctrl-C: factory up [--newest-board]."],
  ["resume", "Start the last stopped local installation again: factory resume [--maintenance]."],
  ["recovery", "Check local programs and stack consistency: factory recovery."],
  ["secrets", "Create the private folder for local passwords and keys: factory secrets."],
  ["board", "Print a sign-in code for the web board, or install a board release: factory board [install [<version>]]."],
  ["connector", "Check which local connectors and agent programs are ready: factory connector list [--json]."],
  [
    "project",
    "Inspect or maintain stored projects locally: factory project inventory | idle | abandon <project UUID> | archive <project UUID> [--command-id <id>] [--yes <digest>] | recheck <project UUID> <operation> [accept|by-hand <commit>] | place <project UUID> [sandbox|mac [--readable <path>]... [--install|--build|--test <command>]...] [--command-id <id>] [--yes <digest>] | settings explain|history <project UUID> <key> | settings add <project UUID> policy.protected_paths <path> [--command-id <id>] [--yes <digest>] | settings allow-questions <project UUID> <revision> [--command-id <id>] [--yes <digest>].",
  ],
  [
    "return-work",
    "Return a taken-over item or record a manual completion: factory return-work <item> <absolute-folder>|--done [project].",
  ],
  [
    "own",
    "Accept or store a secret for your own connector or tool: factory own accept <connector> | accept tool <name> | secret <connector> <name>.",
  ],
];
const launcherCommands = launcherHelp.map(([name]) => name);

export function installedHelp(): string {
  const verbs: Verb[] = [];
  factoryRegistry(
    () => {
      throw new Error("help needs no API binding");
    },
    { env: {} },
    {
      add(verb) {
        verbs.push(verb);
      },
      async run() {
        return 0;
      },
    },
  );
  return [
    "Usage:",
    "  factory <launcher command> [arguments]",
    "  factory [--project <id>] <command> [arguments] [--json]",
    "  factory help",
    "  factory --version",
    "",
    "Local launcher commands:",
    ...launcherHelp.map(([name, summary]) => `  ${name.padEnd(12)}${summary}`),
    "",
    "Project and ticket commands (put --project <id> first for shared names: resume, project, connector, own):",
    ...verbs.map((verb) => `  ${verb.name.padEnd(12)}${verb.summary}`),
    "",
    "Exit: 0 done, 1 refused or failed, 2 wrong usage, 3 pending or unknown.",
    "",
  ].join("\n");
}

export function invocation(args: readonly string[], entry = import.meta.filename) {
  const local = dirname(realpathSync(entry));
  const root = join(local, "../..");
  const terminal = join(root, "apps/cli/src/main.ts");
  const [command] = args;
  const help =
    args.length === 0 || (args.length === 1 && (command === "help" || command === "--help" || command === "-h"));
  const version = args.length === 1 && command === "--version";
  const projectCli = command === "project" && (args[1] === "list" || args[1] === "change");
  const program =
    !projectCli && command !== undefined && launcherCommands.includes(command) ? join(local, "factory.ts") : terminal;
  return { root, help, version, program, args: [...args] };
}

type Handled = { status: number; signal?: undefined; response?: undefined };

export function runInstalled<Result = Handled>(
  argv: readonly string[],
  replace: (file: string, args: string[]) => Result,
  write: (text: string) => void = (text) => {
    writeSync(1, text);
  },
  writeError: (text: string) => void = (text) => {
    writeSync(2, text);
  },
): Result | Handled {
  const [file = process.execPath, entry, ...args] = argv;
  const call = invocation(args, entry);
  if (call.help) {
    write(installedHelp());
    return { status: 0 };
  }
  if (call.version) {
    try {
      const { version, build } = readInstalledRelease(call.root);
      write(`Factory ${version} (build ${build})\n`);
      return { status: 0 };
    } catch (error) {
      writeError(`${error instanceof Error ? error.message : String(error)}\n`);
      return { status: 1 };
    }
  }
  if (args[0] === "help" || args[0] === "--version") {
    writeError(`factory: use factory ${args[0]}\n`);
    return { status: 2 };
  }
  return replace(file, [file, call.program, ...call.args]);
}

if (import.meta.main) {
  const result = runInstalled(process.argv, (file, args) => {
    if (!process.execve) throw new Error("The installed factory needs Node.js with process.execve support.");
    // Replace this process so the chosen CLI keeps the working directory, streams and signal handling.
    return process.execve(file, args);
  });
  process.exitCode = result.status;
}
