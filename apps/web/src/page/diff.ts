// Where each file of a change begins, and which of its lines are added or removed code.

export interface DiffLine {
  readonly text: string;
  readonly sign?: string;
  /** The number of the file that begins here, from 1. */
  readonly file?: number;
}
export interface Diff {
  readonly rows: readonly DiffLine[];
  /** The names of the files, in the order of their numbers. */
  readonly files: readonly string[];
}

const BEGINS = /^!?diff --git (.*)$/;
/** Git names a file twice. Where both are the same, once is enough. */
function nameOf(both: string): string {
  const half = (both.length - 1) / 2;
  const [before, after] = [both.slice(0, half), both.slice(half + 1)];
  return before.startsWith("a/") && after === `b/${before.slice(2)}` ? before.slice(2) : both;
}

/** No content of a file can start like a line of Git. A `---` or `+++` before the first `@@` is a name and no code. */
export function readDiff(lines: readonly string[]): Diff {
  const files: string[] = [];
  let code = false;
  const rows = lines.map((text): DiffLine => {
    const both = BEGINS.exec(text)?.[1];
    if (both !== undefined) {
      code = false;
      return { text, file: files.push(nameOf(both)) };
    }
    if (/^!?@@/.test(text)) code = true;
    const sign = text.startsWith("BINARY FILE: ") ? "!" : (code ? /^[-+!@]/ : /^[!@]/).exec(text)?.[0];
    return { text, ...(sign !== undefined && { sign }) };
  });
  return { rows, files };
}
