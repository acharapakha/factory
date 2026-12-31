// The stored change as lines for a terminal. No sign of it can move the cursor, turn the text around or hide a line.
import type { ChangeSummary } from "../../generated/types/ship/ChangeSummary.ts";
import type { CheckEnd } from "../../generated/types/ship/CheckEnd.ts";

export interface ChangeText {
  readonly lines: readonly string[];
  /** Lines with signs or bytes that are written out. */
  readonly writtenOut: number;
  /** Files whose content is not shown. */
  readonly binaryFiles: number;
}

const SHORT = new Map([
  ["\t", "\\t"],
  ["\r", "\\r"],
]);

/** Control and direction characters, and every other sign that Unicode lets a terminal leave out. */
const UNSEEN = /[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2028\u2029]/gu;

const code = (sign: string) => `\\u{${sign.codePointAt(0)?.toString(16) ?? ""}}`;

/** Somebody else's words in quotes and on one line, so they can't pass for a line of this program. */
export const quoted = (text: string) => JSON.stringify(text).replace(UNSEEN, code);

/**
 * Whether a check sends the change back. A command of the project's settings must pass, so an unfinished one counts too.
 * The repository check counts only when it failed. A command that an older ticket named is evidence and never counts.
 */
export const isFailedCheck = ({ command, end, fromSettings }: NonNullable<ChangeSummary["checks"]>[number]) =>
  end.variant === "exited"
    ? end.exitCode !== 0 && (fromSettings === true || command === "pnpm run check:changed")
    : fromSettings === true;

/** Why a check without an exit code gave no result for the commit. */
export const unfinishedCheckText = (reason: Extract<CheckEnd, { variant: "not_finished" }>["reason"]) =>
  reason === "commit_changed"
    ? "changed committed files or the current commit, so its result does not count for the finished commit. Commit changed files, or keep the command from changing either"
    : `did not finish (${reason.replace("_", " ")})`;

/** A failed factory check in the status. The host scans exactly this text before it stores the output. */
export const failedCheckText = ({ command, output }: { readonly command: string; readonly output?: string }) =>
  [
    `The factory's check failed on the agent's last finished commit: ${quoted(command)}`,
    ...(output === undefined ? ["  Its output is not shown."] : output.split("\n").map((line) => `  ${quoted(line)}`)),
  ].join("\n");

/**
 * One line without its end. Bytes that are no UTF-8 are written out too, because a replacement sign would hide them.
 * A line with something written out starts with `!`, and its own backslashes are doubled. So the text `\t` never looks
 * like a tab, and all other lines stay as they are.
 */
function written(line: Uint8Array): { readonly text: string; readonly changed: boolean } {
  const double = (text: string) => text.replaceAll("\\", "\\\\");
  const plain = (text: string) => text.replace(UNSEEN, (sign) => SHORT.get(sign) ?? code(sign));
  try {
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(line);
    return text.search(UNSEEN) < 0 ? { text, changed: false } : { text: `!${plain(double(text))}`, changed: true };
  } catch {
    // No Buffer, since a browser may use this too, and no "latin1" decoder, since it changes 0x80 to 0x9f.
    const text = Array.from(line, (byte) =>
      byte < 0x80 ? double(String.fromCharCode(byte)) : `\\x{${byte.toString(16)}}`,
    ).join("");
    return { text: `!${plain(text)}`, changed: true };
  }
}

/**
 * Git starts each line of a file's content with a space, a plus, a minus or a backslash. So a line that starts with
 * other text comes from Git itself, and no content can pass for one. The `!` above is no such start either.
 */
export function changeText(bytes: Uint8Array): ChangeText {
  const lines: string[] = [];
  let writtenOut = 0;
  let binaryFiles = 0;
  let encoded = false;
  for (let start = 0; start < bytes.length; ) {
    const end = bytes.indexOf(10, start);
    const raw = bytes.subarray(start, end < 0 ? bytes.length : end);
    start += raw.length + 1;
    const { text: line, changed } = written(raw);
    if (line.startsWith("diff --git ")) encoded = false;
    if (encoded) continue;
    if (line === "GIT binary patch") {
      encoded = true;
      binaryFiles += 1;
      lines.push("BINARY FILE: Git takes this file as binary. ITS CONTENT IS NOT SHOWN.");
      continue;
    }
    if (changed) writtenOut += 1;
    lines.push(line);
  }
  return { lines, writtenOut, binaryFiles };
}
