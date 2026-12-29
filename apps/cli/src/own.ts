// The owner's own layer: what is there, one more entry from files, and taking a change back.
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { commandLine, PROGRAM } from "@acharapakha/factory-contracts/words";
import type { Client, createCommands } from "./commands.ts";
import type { Outcome, Verb } from "./index.ts";

type Entry = Parameters<Client["addOwn"]>[0];
type Change = Awaited<ReturnType<Client["addOwn"]>>;

/** As much as the own layer takes. Checked here too, so that no large folder is read and sent for nothing. */
const MAX_FILES = 64;
const MAX_BYTES = 1024 * 1024;
const EMPTY = "Nothing of your own yet.";
const LIST = commandLine(undefined, "own", "list");

const refused = (code: string, sentence: string) => ({ status: "refused", code, sentence }) as const;

/** The entry that a file or a folder makes: its name, and its files as text. */
function read(given: string): Pick<Entry, "name" | "files"> | Outcome {
  const files: Entry["files"] = [];
  let bytes = 0;
  /** `inside` is the file's path in the entry. */
  function take(file: string, inside: string): Outcome | undefined {
    const stat = fs.lstatSync(file);
    if (stat.isDirectory()) {
      for (const name of fs.readdirSync(file).sort()) {
        const problem = take(path.join(file, name), inside ? `${inside}/${name}` : name);
        if (problem) return problem;
      }
      return;
    }
    // A link could bring in a file from anywhere.
    if (!stat.isFile()) return refused("own_file_unusable", `${inside} is a link or no regular file.`);
    bytes += stat.size;
    if (files.length === MAX_FILES || bytes > MAX_BYTES)
      return refused("own_entry_too_large", "An own entry can have at most 64 files and 1 MiB.");
    let content: string;
    try {
      content = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(fs.readFileSync(file));
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
      return refused("own_file_unusable", `${inside} isn't UTF-8 text.`);
    }
    files.push({ path: inside, content, ...((stat.mode & 0o100) !== 0 && { executable: true }) });
  }
  const full = path.resolve(given);
  try {
    const folder = fs.lstatSync(full).isDirectory();
    const problem = take(full, folder ? "" : path.basename(full));
    return problem ?? { name: folder ? path.basename(full) : path.parse(full).name, files };
  } catch (error) {
    if (!(error instanceof Error && "code" in error)) throw error;
    return refused("own_file_unusable", `The file or folder can't be read (${error.code}).`);
  }
}

function changed({ answer }: Change): Outcome {
  if (answer.variant === "refused") return refused("own_refused", answer.reason);
  if (answer.variant === "unchanged") {
    const message = "It is already there with the same content. Nothing was changed.";
    return { status: "ok", data: { changed: false, message }, text: message };
  }
  const { commit } = answer;
  return { status: "ok", data: { changed: true, commit }, text: `Changed in commit ${commit}. See all with: ${LIST}` };
}

export function ownVerb(commands: ReturnType<typeof createCommands>): Verb {
  const usage = "list | add <kind> <file or folder> --why <text> | undo <commit>";
  return {
    name: "own",
    usage,
    summary:
      "Your own instructions, skills, kinds of work, tools and connectors, for the whole factory: own list, own add <instruction|skill|work-type|tool|connector> <file or folder> --why <text>, own undo <commit>. A program gives the name and --files <JSON> instead of a file.",
    options: { why: { type: "string" }, files: { type: "string" } },
    async run({ args, options: { why, files } }) {
      const [action, first, second, ...rest] = args;
      const plain = why === undefined && files === undefined;
      if (action === "list" && first === undefined && plain)
        return commands.own(async (client, call) => {
          const { answer } = await client.listOwn(call);
          if (answer.variant === "refused") return refused("own_refused", answer.reason);
          const { entries } = answer;
          if (!entries.length) return { status: "ok", data: { entries, message: EMPTY }, text: EMPTY };
          const lines = entries.map(
            ({ kind, name, state, time, commit, why }) =>
              `${kind}  ${name}  ${state}  ${time}  ${commit}  ${JSON.stringify(why)}`,
          );
          return { status: "ok", data: { entries }, text: lines.join("\n") };
        });
      if (action === "undo" && first !== undefined && second === undefined && plain)
        return commands.own(async (client, call) =>
          changed(await client.undoOwn({ requestId: randomUUID(), commit: first }, call)),
        );
      if (action === "add" && first !== undefined && second !== undefined && !rest.length && typeof why === "string") {
        const entry = typeof files === "string" ? { name: second, files: JSON.parse(files) } : read(second);
        if ("status" in entry) return entry;
        return commands.own(async (client, call) =>
          changed(await client.addOwn({ requestId: randomUUID(), kind: first, why, ...entry }, call)),
        );
      }
      return { status: "usage", message: `use ${PROGRAM} own ${usage}` };
    },
  };
}
