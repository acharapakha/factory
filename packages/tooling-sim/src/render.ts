// Renders one machine as a typed transition table: the state, event and guard unions, one id per
// transition, and a step function that picks the transition exactly as the statechart tool does.

import { camel, type Machine, type MachineTransition, pascal } from "./machine.ts";

/**
 * `from.event.to`; when two transitions share all three, each guarded one gets `.when_<guard>`
 * (the validator allows at most one unguarded transition per state and event).
 */
export function transitionIds(machine: Machine): readonly string[] {
  const count = new Map<string, number>();
  for (const t of machine.transitions) {
    const key = `${t.from}.${t.event}.${t.to}`;
    count.set(key, (count.get(key) ?? 0) + 1);
  }
  return machine.transitions.map((t) => {
    const key = `${t.from}.${t.event}.${t.to}`;
    return (count.get(key) ?? 0) > 1 && t.guard !== undefined ? `${key}.when_${t.guard}` : key;
  });
}

const q = (value: string): string => JSON.stringify(value);

function constArray(values: readonly string[]): string {
  if (values.length === 0) return "[] as const";
  return `[\n${values.map((v) => `  ${q(v)},\n`).join("")}] as const`;
}

function union(values: readonly string[]): string {
  if (values.length === 0) return "never";
  return values.map((v) => `\n  | ${q(v)}`).join("");
}

/** Transitions grouped by state, then by event, each list in file order. */
function grouped(machine: Machine, ids: readonly string[]): Map<string, Map<string, [MachineTransition, string][]>> {
  const byState = new Map<string, Map<string, [MachineTransition, string][]>>();
  machine.transitions.forEach((t, index) => {
    const byEvent = byState.get(t.from) ?? new Map<string, [MachineTransition, string][]>();
    byState.set(t.from, byEvent);
    const list = byEvent.get(t.event) ?? [];
    byEvent.set(t.event, list);
    list.push([t, ids[index] ?? ""]);
  });
  return byState;
}

// biome-ignore-start lint/suspicious/noTemplateCurlyInString: these strings are TypeScript template literal types
/** Type helpers that split a transition id into its parts. */
const ID_HELPERS: readonly string[] = [
  "/** The state a transition id leaves. */",
  "export type FromOf<Id> = Id extends `${infer F}.${string}.${string}` ? F : never;",
  "/** The event a transition id fires on. */",
  "export type EventOf<Id> = Id extends `${string}.${infer E}.${string}` ? E : never;",
  "/** The state a transition id enters. */",
  "export type ToOf<Id> = Id extends `${string}.${string}.${infer T}.when_${string}`",
  "  ? T",
  "  : Id extends `${string}.${string}.${infer T}`",
  "    ? T",
  "    : never;",
];
// biome-ignore-end lint/suspicious/noTemplateCurlyInString: these strings are TypeScript template literal types

export function renderMachine(name: string, source: string, machine: Machine): string {
  const P = pascal(name);
  const U = name.toUpperCase();
  const guards = [...new Set(machine.transitions.flatMap((t) => (t.guard === undefined ? [] : [t.guard])))];
  const ids = transitionIds(machine);
  const tag = `${P}Tag`;
  const lines: string[] = [];
  lines.push(`// generated from ${source} by \`sim gen\`; do not edit`);
  lines.push("");
  lines.push(`export const ${U}_STATES = ${constArray(machine.states)};`);
  lines.push(`export const ${U}_FINAL = ${constArray(machine.final)};`);
  lines.push(`export const ${U}_EVENTS = ${constArray(machine.events)};`);
  lines.push(`export const ${U}_GUARDS = ${constArray(guards)};`);
  lines.push("");
  lines.push(`export type ${tag} = (typeof ${U}_STATES)[number];`);
  lines.push(`export type ${P}EventType = (typeof ${U}_EVENTS)[number];`);
  lines.push(`export type ${P}Guard = (typeof ${U}_GUARDS)[number];`);
  lines.push(`export type ${P}TransitionId =${union(ids)};`);
  lines.push("");
  lines.push(`export const ${U}_INITIAL = ${q(machine.initial)} satisfies ${tag};`);
  lines.push("");
  lines.push(...ID_HELPERS);
  lines.push("");
  lines.push("/**");
  lines.push(" * The transition that fires for `type` in state `tag`, or null when the state does not accept it.");
  lines.push(
    " * Transitions are tried in file order; the first whose guard is true fires; an unguarded one always fires.",
  );
  lines.push(" */");
  lines.push(`export function ${camel(name)}Step(`);
  lines.push(`  tag: ${tag},`);
  lines.push(`  type: ${P}EventType,`);
  // A machine without guards never calls it; the underscore says so to the linter.
  const guardParam = machine.transitions.some((t) => t.guard !== undefined) ? "guard" : "_guard";
  lines.push(`  ${guardParam}: (g: ${P}Guard) => boolean,`);
  lines.push(`): { id: ${P}TransitionId; to: ${tag} } | null {`);
  lines.push("  switch (tag) {");
  for (const [state, byEvent] of grouped(machine, ids)) {
    lines.push(`    case ${q(state)}:`);
    for (const [event, list] of byEvent) {
      lines.push(`      if (type === ${q(event)}) {`);
      for (const [t, id] of list) {
        const hit = `return { id: ${q(id)}, to: ${q(t.to)} };`;
        lines.push(t.guard === undefined ? `        ${hit}` : `        if (guard(${q(t.guard)})) ${hit}`);
      }
      if (list.every(([t]) => t.guard !== undefined)) lines.push("        return null;");
      lines.push("      }");
    }
    lines.push("      return null;");
  }
  lines.push("    default:");
  lines.push("      return null;");
  lines.push("  }");
  lines.push("}");
  lines.push("");
  return lines.join("\n");
}
