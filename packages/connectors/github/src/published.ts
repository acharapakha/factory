import { isAbsolute } from "node:path";
import { type CodeHostResult, GIT_OBJECT_ID } from "@acharapakha/factory-ports/code-host";
import { environment, objectStore } from "./git.ts";
import { type Command, type GitExec, gitRunner } from "./git-runner.ts";
import { invalid, ok, unavailable } from "./http.ts";

export interface PublishedRange {
  /** Absolute path of a checked copy that nobody changes during the call. */
  readonly mirrorPath: string;
  readonly baseSha: string;
  readonly headSha: string;
}
export interface PublishedCommit {
  readonly id: string;
  /** The stored bytes read as UTF-8, whatever the commit declares. */
  readonly message: string;
  /** Only when the commit declares another encoding and that changes the text. Null: this encoding is not known here. */
  readonly declared?: { readonly encoding: string; readonly text: string | null };
}
/** All texts that a push of a range makes public. Each comes from the commits' author and is untrusted. */
export interface PublishedTexts {
  /** Every commit of the range, the oldest first. */
  readonly commits: readonly PublishedCommit[];
  /** Every file that a commit of the range added, changed or removed. A renamed file has both names. */
  readonly names: readonly string[];
  /** The lines that the commits added, by file. Bytes that are no UTF-8 are replaced. */
  readonly added: readonly { readonly path: string; readonly text: string }[];
}

/** Larger than all that the check of a finished change lets through. What a commit removes is not kept and not counted. */
const MAX_KEPT = 16 * 1024 * 1024;
const TIMEOUT_MS = 30_000;
const settings = ["core.hooksPath=/dev/null", "core.commitGraph=false", "core.multiPackIndex=false"];
const flags = [...settings, "core.quotePath=false"].flatMap((setting) => ["-c", setting]);
/** Without attributes, filters or renames, so each line is shown as it is stored. A merge is compared with its first parent. */
const PLAIN = ["--no-renames", "--no-ext-diff", "--no-textconv", "--no-color"];

// Git's output is read byte by byte as Latin-1, where no byte is lost, and each text is decoded at the end.
const utf8 = (latin1: string) => Buffer.from(latin1, "latin1").toString("utf8");

const ESCAPES: Readonly<Record<string, string>> = {
  a: "\x07",
  b: "\b",
  t: "\t",
  n: "\n",
  v: "\v",
  f: "\f",
  r: "\r",
};
/** Git writes a name with a quote, a backslash or a control character in quotes and with escapes. */
function pathOf(header: string) {
  // Git ends a name that has a space with a tab.
  const name = header.replace(/\t$/, "");
  const [, quoted] = /^"(.*)"$/.exec(name) ?? [];
  if (quoted === undefined) return utf8(name);
  return utf8(
    quoted.replace(/\\([0-7]{3}|.)/g, (_, sign: string) =>
      sign.length === 3 ? String.fromCharCode(Number.parseInt(sign, 8)) : (ESCAPES[sign] ?? sign),
    ),
  );
}

/**
 * Keeps the added lines of each file of a patch, as it arrives. The numbers of a hunk say where it ends, so no line of
 * a file can pass for a header. A removed line is dropped before it is whole, because it can be a large file.
 */
function addedLines() {
  const files = new Map<string, string[]>();
  let path = "";
  let removed = 0;
  let added = 0;
  let kept = 0;
  let line = "";
  let dropping = false;
  function keep(size: number) {
    if (kept + size > MAX_KEPT) throw new Error("Too large");
    return size;
  }
  function take() {
    if (added > 0 && line.startsWith("+")) {
      added -= 1;
      kept += keep(line.length);
      const lines = files.get(path);
      if (lines) lines.push(line.slice(1));
      else files.set(path, [line.slice(1)]);
    } else if (removed === 0 && added === 0) {
      const hunk = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(line);
      if (hunk) [removed, added] = [Number(hunk[1] ?? 1), Number(hunk[2] ?? 1)];
      else if (line.startsWith("+++ ")) path = pathOf(line.slice(4));
    } else if (!line.startsWith("\\")) throw new Error("Unknown patch");
  }
  return {
    read(bytes: Buffer) {
      const chunk = bytes.toString("latin1");
      for (let from = 0; ; ) {
        const end = chunk.indexOf("\n", from);
        if (!dropping) line += chunk.slice(from, end < 0 ? undefined : end);
        if (!dropping && removed > 0 && line.startsWith("-")) dropping = true;
        if (dropping) line = "";
        if (end < 0) break;
        if (dropping) removed -= 1;
        else take();
        dropping = false;
        line = "";
        from = end + 1;
      }
      keep(line.length);
    },
    end() {
      if (removed > 0 || added > 0 || line || dropping) throw new Error("Incomplete patch");
      return [...files].map(([name, lines]) => ({ path: name, text: utf8(lines.join("\n")) }));
    },
  };
}

/** The bytes of each object as it is stored, from the answer of `cat-file --batch` to these IDs. */
export function storedObjects(answer: Buffer, ids: readonly string[], type: "commit" | "blob"): Buffer[] {
  let at = 0;
  const objects = ids.map((id) => {
    const start = answer.indexOf("\n", at) + 1;
    const [, found, kind, size] = /^(\w+) (\w+) (\d+)\n$/.exec(answer.toString("latin1", at, start)) ?? [];
    const end = start + Number(size);
    if (found !== id || kind !== type || answer[end] !== 10) throw new Error("Unknown object");
    at = end + 1;
    return answer.subarray(start, end);
  });
  if (at !== answer.length) throw new Error("Unknown object");
  return objects;
}
function commitsOf(answer: Buffer, ids: readonly string[]): PublishedCommit[] {
  const stored = storedObjects(answer, ids, "commit");
  return ids.map((id, index) => {
    const bytes = stored[index];
    const headers = bytes?.indexOf("\n\n") ?? -1;
    if (!bytes || headers < 0) throw new Error("Unknown commit");
    return commitOf(id, bytes.toString("latin1", 0, headers), bytes.subarray(headers + 2));
  });
}
function commitOf(id: string, headers: string, bytes: Buffer): PublishedCommit {
  // Git ends a header at a line feed only. A regular expression would also end it at a carriage return.
  const encoding = headers
    .split("\n")
    .find((line) => line.startsWith("encoding "))
    ?.slice("encoding ".length);
  const message = bytes.toString("utf8").trimEnd();
  if (encoding === undefined) return { id, message };
  let text: string | null = null;
  try {
    text = new TextDecoder(encoding).decode(bytes).trimEnd();
  } catch {
    // Not an encoding that this program knows.
  }
  return { id, message, ...(text !== message && { declared: { encoding: utf8(encoding), text } }) };
}

/** Git on the objects of a checked copy, without the copy's own settings. A command that fails throws. */
export async function openObjects(execute: Command, objects: string, sha: string) {
  const format = sha.length === 64 ? "sha256" : "sha1";
  const init = await execute(["init", "--bare", "--template=", `--object-format=${format}`], environment);
  if (init.code !== 0) throw new Error("Git failed");
  const env = { ...environment, GIT_OBJECT_DIRECTORY: objects, GIT_NO_REPLACE_OBJECTS: "1" };
  const run = async (args: string[], read: (bytes: Buffer) => void, input?: string) => {
    if ((await execute([...flags, ...args], env, read, input)).code !== 0) throw new Error("Git failed");
  };
  const whole = async (args: string[], input?: string) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const read = (bytes: Buffer) => {
      size += bytes.length;
      if (size > MAX_KEPT) throw new Error("Too large");
      chunks.push(bytes);
    };
    await run(args, read, input);
    return Buffer.concat(chunks);
  };
  return { run, whole };
}

/** Reads what a push of these commits would publish. An answer is complete or an error, and nothing leaves this machine. */
export async function publishedTexts(
  range: PublishedRange & { joins?: readonly string[] },
  executeGit?: GitExec,
): Promise<CodeHostResult<PublishedTexts>> {
  const { mirrorPath, baseSha, headSha, joins } = range;
  if (!GIT_OBJECT_ID.test(baseSha) || !GIT_OBJECT_ID.test(headSha) || baseSha.length !== headSha.length)
    return invalid("range");
  if (!isAbsolute(mirrorPath) || mirrorPath.includes("\0")) return invalid("mirrorPath");
  const objects = await objectStore(mirrorPath);
  if (!objects) return invalid("mirrorPath");
  const runner = gitRunner(TIMEOUT_MS, executeGit);
  try {
    return await runner.run(async (execute) => {
      const { run, whole } = await openObjects(execute, objects, headSha);
      const listed = await whole([
        "rev-list",
        "--parents",
        "--reverse",
        "--topo-order",
        `${baseSha}..${headSha}`,
        "--",
      ]);
      const commits = listed.toString("latin1").split("\n").slice(0, -1);
      const lines = commits.map((line) => line.split(" "));
      if (!lines.flat().every((id) => GIT_OBJECT_ID.test(id))) throw new Error("Unknown commit");
      const ids = lines.flatMap(([id]) => id ?? []);
      // `log` would convert a message from the encoding that its commit declares. This gives it as it is pushed.
      const stored = await whole(["cat-file", "--batch"], ids.map((id) => `${id}\n`).join(""));
      // Comparing a join with its first parent, the pushed change, would show main's work. So it is compared with the
      // target branch, its second parent, and every other commit with its first one. That also finds what a later
      // commit removed.
      const joined = lines.flatMap(([id, , target]) => (id && target && joins?.includes(id) ? [[target, id]] : []));
      const own = ids.filter((id) => !joined.some(([, join]) => join === id));
      const compare = (options: string[]) => [
        ...(own.length
          ? [
              [
                "log",
                "--no-walk=unsorted",
                "--format=",
                ...options,
                ...PLAIN,
                "--diff-merges=first-parent",
                ...own,
                "--",
              ],
            ]
          : []),
        ...joined.map((pair) => ["diff", ...options, ...PLAIN, ...pair, "--"]),
      ];
      const names = await Promise.all(compare(["-z", "--name-only"]).map((args) => whole(args)));
      const added = addedLines();
      for (const patch of compare(["--patch", "--text", "--unified=0", "--no-prefix"])) await run(patch, added.read);
      return ok({
        commits: commitsOf(stored, ids),
        names: [...new Set(Buffer.concat(names).toString("latin1").split("\0").filter(Boolean).map(utf8))],
        added: added.end(),
      });
    });
  } catch {
    return unavailable("Could not read the commits");
  }
}
