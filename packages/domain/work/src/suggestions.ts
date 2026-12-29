// Reads the suggestions in the findings of a retro report. They are an agent's text, so another form is refused whole.

const NUMBERS = [
  "failed_tries",
  "returns",
  "joins",
  "time_to_end",
  "waiting_for_owner",
  "checks",
  "tokens",
  "added_lines",
] as const;
const KINDS = ["change", "setting", "factory"] as const;
const OWN_KINDS = ["instruction", "skill", "work-type"] as const;

export interface Suggestion {
  readonly title: string;
  /** The tickets that show the waste. */
  readonly happened: readonly string[];
  readonly cost: string;
  readonly change: string;
  readonly expect: string;
  readonly number: (typeof NUMBERS)[number];
  readonly kind: (typeof KINDS)[number];
  /** The whole new content of one file of the factory. Only the kind `factory` has it. */
  readonly own?: { readonly kind: (typeof OWN_KINDS)[number]; readonly name: string; readonly text: string };
}

const isText = (value: unknown): boolean => typeof value === "string" && value.trim() !== "";
const isOneOf = (values: readonly string[], value: unknown): boolean => values.some((known) => known === value);
/** An object with exactly these fields. Each check also sees a missing field. */
function hasForm(value: unknown, fields: Readonly<Record<string, (field: unknown) => boolean>>): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const given: Record<string, unknown> = { ...value };
  return (
    Object.keys(given).every((key) => Object.hasOwn(fields, key)) &&
    Object.entries(fields).every(([key, check]) => check(given[key]))
  );
}

function isSuggestion(value: unknown): value is Suggestion {
  const form = hasForm(value, {
    title: isText,
    happened: (list) => Array.isArray(list) && list.length > 0 && list.every(isText),
    cost: isText,
    change: isText,
    expect: isText,
    number: (number) => isOneOf(NUMBERS, number),
    kind: (kind) => isOneOf(KINDS, kind),
    own: (own) =>
      own === undefined || hasForm(own, { kind: (kind) => isOneOf(OWN_KINDS, kind), name: isText, text: isText }),
  });
  if (!form) return false;
  const { kind, own } = value as Suggestion;
  return own === undefined || kind === "factory";
}

/** The content of each closed `json` block. A fence inside another block is only text of that block. */
function jsonBlocks(findings: string): (string | undefined)[] {
  const lines = findings.split(/\r?\n/);
  const blocks: (string | undefined)[] = [];
  for (let at = 0; at < lines.length; at += 1) {
    const fence = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/.exec(lines[at] ?? "")?.[1];
    if (fence === undefined) continue;
    const close = new RegExp(`^ {0,3}${fence[0]}{${fence.length},}[ \\t]*$`);
    let end = at + 1;
    while (end < lines.length && !close.test(lines[end] ?? "")) end += 1;
    if (/^ {0,3}```json(\s|$)/.test(lines[at] ?? ""))
      blocks.push(end < lines.length ? lines.slice(at + 1, end).join("\n") : undefined);
    at = end;
  }
  return blocks;
}

/** The 0 to 3 suggestions of the one `json` block, or undefined. Nothing is repaired. */
export function readSuggestions(findings: string): readonly Suggestion[] | undefined {
  const [block, ...more] = jsonBlocks(findings);
  if (block === undefined || more.length > 0) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(block);
  } catch {
    return undefined;
  }
  const form = hasForm(value, {
    version: (version) => version === 1,
    suggestions: (list) => Array.isArray(list) && list.length <= 3 && list.every(isSuggestion),
  });
  return form ? (value as { suggestions: Suggestion[] }).suggestions : undefined;
}
