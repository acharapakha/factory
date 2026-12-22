// The machine file as the statechart tool defines it, read with its shape checked, and the
// identifiers generated code derives from a machine's name.

export interface MachineTransition {
  readonly from: string;
  readonly event: string;
  readonly to: string;
  readonly guard?: string;
}

export interface Machine {
  readonly description: string;
  readonly initial: string;
  readonly states: readonly string[];
  readonly final: readonly string[];
  readonly events: readonly string[];
  readonly transitions: readonly MachineTransition[];
}

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

/** States, events and guards, as the statechart tool allows them; safe inside a string literal. */
const NAME = /^[A-Za-z0-9_]+$/;
/** A machine's own name, from `<name>.machine.json`: one snake_case word list. */
export const MACHINE_NAME = /^[a-z][a-z0-9_]*$/;
export const MACHINE_SUFFIX = ".machine.json";

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function names(value: unknown, field: string): Parsed<readonly string[]> {
  if (!Array.isArray(value)) return { ok: false, error: `"${field}" is not an array` };
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || !NAME.test(item)) {
      return { ok: false, error: `"${field}" holds ${JSON.stringify(item)}, not a name of letters, digits and _` };
    }
    out.push(item);
  }
  return { ok: true, value: out };
}

/**
 * Checks the shape the generator relies on. Meaning (unknown states, unreachable states,
 * shadowed transitions) is the statechart tool's `validate`, which `sim check` runs.
 */
export function parseMachine(json: unknown): Parsed<Machine> {
  if (!isRecord(json)) return { ok: false, error: "not a JSON object" };
  const { description, initial } = json;
  if (description !== undefined && typeof description !== "string") {
    return { ok: false, error: `"description" is not a string` };
  }
  if (typeof initial !== "string" || !NAME.test(initial)) return { ok: false, error: `"initial" is not a name` };
  const states = names(json.states, "states");
  if (!states.ok) return states;
  const final = json.final === undefined ? ({ ok: true, value: [] } as const) : names(json.final, "final");
  if (!final.ok) return final;
  const events = names(json.events, "events");
  if (!events.ok) return events;
  if (!Array.isArray(json.transitions)) return { ok: false, error: `"transitions" is not an array` };
  const transitions: MachineTransition[] = [];
  for (const [index, raw] of json.transitions.entries()) {
    if (!isRecord(raw)) return { ok: false, error: `transition ${index} is not an object` };
    const { from, event, to, guard } = raw;
    if (typeof from !== "string" || typeof event !== "string" || typeof to !== "string") {
      return { ok: false, error: `transition ${index} lacks "from", "event" or "to"` };
    }
    if (![from, event, to].every((name) => NAME.test(name))) {
      return { ok: false, error: `transition ${index} names something that is not a name` };
    }
    if (guard === undefined) transitions.push({ from, event, to });
    else if (typeof guard === "string" && NAME.test(guard)) transitions.push({ from, event, to, guard });
    else return { ok: false, error: `transition ${index} has a guard that is not a name` };
    if (!states.value.includes(from) || !states.value.includes(to) || !events.value.includes(event)) {
      return { ok: false, error: `transition ${index} names an undeclared state or event` };
    }
  }
  if (!states.value.includes(initial)) return { ok: false, error: `"initial" is not a declared state` };
  if (!final.value.every((state) => states.value.includes(state))) {
    return { ok: false, error: `"final" names an undeclared state` };
  }
  return {
    ok: true,
    value: {
      description: description ?? "",
      initial,
      states: states.value,
      final: final.value,
      events: events.value,
      transitions,
    },
  };
}

/** `logical_turn` → `LogicalTurn`. */
export function pascal(name: string): string {
  return name
    .split("_")
    .filter((part) => part !== "")
    .map((part) => part[0]?.toUpperCase() + part.slice(1))
    .join("");
}

/** `logical_turn` → `logicalTurn`. */
export function camel(name: string): string {
  const p = pascal(name);
  return p.slice(0, 1).toLowerCase() + p.slice(1);
}

/**
 * Object keys that appear twice in one object of a JSON text, which must already parse.
 * `JSON.parse` keeps only the last of them, so the earlier value would go unread and unchecked.
 */
export function repeatedKeys(text: string): string[] {
  const repeated: string[] = [];
  const objects: Set<string>[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === "{") objects.push(new Set());
    else if (c === "}") objects.pop();
    else if (c === "[")
      objects.push(new Set()); // arrays hold no keys; the set keeps the stack aligned
    else if (c === "]") objects.pop();
    else if (c === '"') {
      let end = i + 1;
      while (text[end] !== '"') end += text[end] === "\\" ? 2 : 1;
      const token = text.slice(i, end + 1);
      let next = end + 1;
      while (/\s/.test(text[next] ?? "")) next++;
      const keys = objects.at(-1);
      if (text[next] === ":" && keys !== undefined) {
        const key: unknown = JSON.parse(token);
        if (typeof key === "string") {
          if (keys.has(key)) repeated.push(key);
          keys.add(key);
        }
      }
      i = end + 1;
      continue;
    }
    i++;
  }
  return [...new Set(repeated)];
}

/** `JSON.parse`, refusing a text with a repeated key. */
export function parseJsonStrict(text: string): Parsed<unknown> {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return { ok: false, error: `not valid JSON: ${error instanceof Error ? error.message : String(error)}` };
  }
  const keys = repeatedKeys(text);
  if (keys.length > 0) return { ok: false, error: `repeated key ${keys.map((k) => JSON.stringify(k)).join(", ")}` };
  return { ok: true, value };
}
