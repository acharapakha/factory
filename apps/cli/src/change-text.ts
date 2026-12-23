// The stored change as lines for a terminal. No sign of it can move the cursor, turn the text around or hide a line.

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

/** One line without its end. Bytes that are no UTF-8 are written out too, because a replacement sign would hide them. */
function written(line: Uint8Array): string {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(line);
  } catch {
    text = Buffer.from(line)
      .toString("latin1")
      .replace(/[\x80-\xff]/g, (byte) => `\\x{${byte.charCodeAt(0).toString(16)}}`);
  }
  return text.replace(
    /[\p{Cc}\p{Cf}\u2028\u2029]/gu,
    (sign) => SHORT.get(sign) ?? `\\u{${sign.codePointAt(0)?.toString(16) ?? ""}}`,
  );
}

/**
 * Git starts each line of a file's content with a space, a plus, a minus or a backslash. So a line that starts with
 * other text comes from Git itself, and no content can pass for one.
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
    const line = written(raw);
    if (line.startsWith("diff --git ")) encoded = false;
    if (encoded) continue;
    if (line === "GIT binary patch") {
      encoded = true;
      binaryFiles += 1;
      lines.push("BINARY FILE: Git takes this file as binary. ITS CONTENT IS NOT SHOWN.");
      continue;
    }
    if (line !== Buffer.from(raw).toString()) writtenOut += 1;
    lines.push(line);
  }
  return { lines, writtenOut, binaryFiles };
}
