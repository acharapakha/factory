import { isAbsolute } from "node:path";
import { type CodeHostResult, GIT_OBJECT_ID } from "@acharapakha/factory-ports/code-host";
import { environment, objectStore } from "./git.ts";
import { type GitReply, gitRunner } from "./git-runner.ts";
import { invalid, ok, unavailable } from "./http.ts";

export interface PublishedRange {
  /** Absolute path of a checked copy that nobody changes during the call. */
  readonly mirrorPath: string;
  readonly baseSha: string;
  readonly headSha: string;
}
/** All texts that a push of a range makes public. Each comes from the commits' author and is untrusted. */
export interface PublishedTexts {
  /** Every commit of the range, the oldest first. */
  readonly commits: readonly { readonly id: string; readonly message: string }[];
  /** Every file that a commit of the range added or changed, also when a later one removed it. */
  readonly names: readonly string[];
  /** The lines that the commits added, by file. Bytes that are no UTF-8 are replaced. */
  readonly added: readonly { readonly path: string; readonly text: string }[];
}

/** Larger than all that the check of a finished change lets through. */
const MAX_OUTPUT = 16 * 1024 * 1024;
const TIMEOUT_MS = 30_000;
const settings = ["core.hooksPath=/dev/null", "core.commitGraph=false", "core.multiPackIndex=false"];
const flags = [...settings, "core.quotePath=false"].flatMap((setting) => ["-c", setting]);
/** Without attributes, filters or renames, so each line is shown as it is stored. A merge is compared with its first parent. */
const PLAIN = ["--no-renames", "--no-ext-diff", "--no-textconv", "--no-color", "--diff-merges=first-parent"];

/** The added lines of each file. The numbers of a hunk say where it ends, so no line of a file can pass for a header. */
function addedLines(patch: string) {
  const files = new Map<string, string[]>();
  let path = "";
  let removed = 0;
  let added = 0;
  for (const line of patch.split("\n")) {
    if (added > 0 && line.startsWith("+")) {
      added -= 1;
      const lines = files.get(path);
      if (lines) lines.push(line.slice(1));
      else files.set(path, [line.slice(1)]);
    } else if (removed > 0 && line.startsWith("-")) removed -= 1;
    else if (removed === 0 && added === 0) {
      const hunk = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(line);
      if (hunk) [removed, added] = [Number(hunk[1] ?? 1), Number(hunk[2] ?? 1)];
      // Git ends a name that has a space with a tab.
      else if (line.startsWith("+++ ")) path = line.slice(4).replace(/\t$/, "");
    } else if (!line.startsWith("\\")) throw new Error("Unknown patch");
  }
  if (removed > 0 || added > 0) throw new Error("Incomplete patch");
  return [...files].map(([name, lines]) => ({ path: name, text: lines.join("\n") }));
}

/** Reads what a push of these commits would publish. An answer is complete or an error, and nothing leaves this machine. */
export async function publishedTexts(range: PublishedRange): Promise<CodeHostResult<PublishedTexts>> {
  const { mirrorPath, baseSha, headSha } = range;
  if (!GIT_OBJECT_ID.test(baseSha) || !GIT_OBJECT_ID.test(headSha) || baseSha.length !== headSha.length)
    return invalid("range");
  if (!isAbsolute(mirrorPath) || mirrorPath.includes("\0")) return invalid("mirrorPath");
  const objects = await objectStore(mirrorPath);
  if (!objects) return invalid("mirrorPath");
  const runner = gitRunner(TIMEOUT_MS, undefined, MAX_OUTPUT);
  const read = ({ code, stdout }: GitReply) => {
    if (code !== 0) throw new Error("Git failed");
    return stdout;
  };
  try {
    return await runner.run(async (execute) => {
      const format = headSha.length === 64 ? "sha256" : "sha1";
      read(await execute(["init", "--bare", "--template=", `--object-format=${format}`], environment));
      const env = { ...environment, GIT_OBJECT_DIRECTORY: objects, GIT_NO_REPLACE_OBJECTS: "1" };
      const log = async (...args: string[]) =>
        read(
          await execute([...flags, "log", "--reverse", "--topo-order", ...args, `${baseSha}..${headSha}`, "--"], env),
        );
      const messages = await log("-z", "--format=tformat:%H%n%B");
      const names = await log("-z", "--format=", "--name-only", "--diff-filter=d", ...PLAIN);
      const patch = await log("--format=", "--patch", "--text", "--unified=0", "--no-prefix", ...PLAIN);
      const commits = messages
        .split("\0")
        .filter((entry) => entry !== "")
        .map((entry) => ({ id: entry.slice(0, headSha.length), message: entry.slice(headSha.length + 1).trimEnd() }));
      if (!commits.every(({ id }) => GIT_OBJECT_ID.test(id))) throw new Error("Unknown log");
      return ok({
        commits,
        names: [...new Set(names.split("\0").filter((name) => name !== ""))],
        added: addedLines(patch),
      });
    });
  } catch {
    return unavailable("Could not read the commits");
  }
}
