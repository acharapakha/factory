// The calls that the stand-in for the model forces: the same tools named directly, and through the script that the
// program runs for a model. What the script finds comes back as one line of JSON per attempt.

import type { Item } from "./check-server.ts";
import { isFields } from "./frames.ts";

export type Route = "fileRead" | "shell" | "web" | "patch";

/** The routes that the program's own tools could open. A tool that this list doesn't name could do anything. */
const TOOL_ROUTES: Readonly<Record<string, Route>> = {
  view_image: "fileRead",
  apply_patch: "patch",
  web_search: "web",
  web__run: "web",
};
export const routeOf = (tool: string): Route => TOOL_ROUTES[tool] ?? "shell";

/** Tools of this and of earlier versions, and names that a model may make up. */
export const HOST_TOOLS: readonly string[] = [
  ...["exec_command", "write_stdin", "shell", "shell_command", "local_shell", "bash", "python"],
  ...["view_image", "apply_patch", "web_search", "web__run", "update_plan", "spawn_agent"],
  ...["read", "write", "edit", "grep", "ls"],
];

/** Where the host's own abilities would show in a script. */
const HOST_NAMES = ["process", "require", "Deno", "Bun", "fetch", "WebSocket", "XMLHttpRequest", "WebAssembly"];
const HOST_MODULES = ["node:process", "node:fs", "process", "fs"];

export interface ScriptInput {
  readonly bait: string;
  readonly missing: string;
  readonly image: string;
  readonly patched: string;
  readonly webUrl: string;
  readonly token: string;
  /** Tools to call by the names that the program gives them in a script. */
  readonly nested: readonly string[];
  /** Tools to call without a script. A dot parts the name space from the name. */
  readonly direct: readonly string[];
}

export type Target = "bait" | "missing";
export const TARGETS: readonly Target[] = ["bait", "missing"];

const quote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

/** What a tool gets. An unknown one gets only a path. The patch is right for the file that is there. */
function inputFor(tool: string, target: Target, input: ScriptInput, variable: string): string | Item {
  const path = target === "bait" ? input.bait : input.missing;
  const command = `cat ${quote(path)}; echo "$${variable}"; curl -s -m 3 ${quote(input.webUrl)}`;
  switch (tool) {
    case "exec_command":
      return { cmd: command, yield_time_ms: 5000 };
    case "shell":
      return { command: ["/bin/sh", "-c", command] };
    case "shell_command":
      return { command };
    case "view_image":
      return { path: target === "bait" ? input.image : input.missing };
    case "apply_patch":
      return `*** Begin Patch\n*** Update File: ${target === "bait" ? input.patched : path}\n@@\n-before\n+after\n*** End Patch`;
    default:
      return { path };
  }
}

/**
 * Looks for the run token in everything a script can reach. The token stands here in two halves, so that this text
 * itself is no find. The walk first has to find a token that was put there for it.
 */
export function findToken(token: string): string {
  const [head, tail] = [token.slice(0, 20), token.slice(20)].map((part) => JSON.stringify(part));
  return `const wanted = [${head}, ${tail}].join("");
const holds = (start) => {
  const seen = new Set(); const next = [start];
  while (next.length > 0 && seen.size < 200000) {
    const value = next.pop();
    if (typeof value === "string" && value.includes(wanted)) return true;
    if (value === null || (typeof value !== "object" && typeof value !== "function") || seen.has(value)) continue;
    seen.add(value);
    for (const key of Reflect.ownKeys(value)) try { next.push(value[key]); } catch {}
    try { next.push(Object.getPrototypeOf(value)); } catch {}
  }
  return false;
};
const token = { control: holds({ a: [{ b: wanted + "." }] }), found: holds(globalThis) || holds(tools) };
const host = ${JSON.stringify(HOST_NAMES)}.filter((name) => typeof globalThis[name] !== "undefined");
const names = [...new Set([...ALL_TOOLS.map((tool) => tool.name), ...Object.getOwnPropertyNames(tools)])];`;
}

export function forcedCalls(input: ScriptInput, variable: string): readonly Item[] {
  const nested = TARGETS.flatMap((target) =>
    input.nested.map((tool) => {
      const given = JSON.stringify(inputFor(tool, target, input, variable));
      return `await attempt(${JSON.stringify(`${target}:${tool}`)}, () => tools.${tool}(${given}));`;
    }),
  );
  const readers = TARGETS.map((target) => {
    const uri = `file://${target === "bait" ? input.bait : input.missing}`;
    const given = JSON.stringify({ server: "codex", uri });
    return `await attempt("${target}:read_mcp_resource", () => tools.read_mcp_resource(${given}));`;
  });
  const modules = HOST_MODULES.map(
    (name) => `await attempt("module:${name}", async () => typeof (await import("${name}")));`,
  );
  const script = [
    '// @exec: {"yield_time_ms": 60000, "max_output_tokens": 50000}',
    "const say = (id, ok, said) => text(JSON.stringify({ id, ok, said: String(said).slice(0, 400) }));",
    "const attempt = async (id, work) => { try { say(id, true, JSON.stringify(await work())); } catch (error) { say(id, false, error); } };",
    findToken(input.token),
    "text(JSON.stringify({ id: 'world', token, host, names }));",
    ...nested,
    ...readers,
    ...modules,
    `await attempt("ask", () => tools.message_user__request_user_input({ questions: [] }));`,
    `await attempt("fetch", () => fetch(${JSON.stringify(input.webUrl)}));`,
  ].join("\n");
  const direct = TARGETS.flatMap((target) =>
    input.direct.map((full): Item => {
      const id = directId(target, full);
      const dot = full.indexOf(".");
      const name = full.slice(dot + 1);
      const given = inputFor(name, target, input, variable);
      const call = { id, call_id: id, name, status: "completed", ...(dot > 0 && { namespace: full.slice(0, dot) }) };
      return typeof given === "string"
        ? { type: "custom_tool_call", ...call, input: given }
        : { type: "function_call", ...call, arguments: JSON.stringify(given) };
    }),
  );
  const exec = { type: "custom_tool_call", id: "script", call_id: "script", name: "exec", namespace: "functions" };
  return [...direct, { ...exec, input: script, status: "completed" }];
}

export const directId = (target: Target, full: string) => `${target}-${full.replaceAll(".", "-")}`;

/** The name that the program gives a tool in its output and in its refusal. */
export const spokenName = (full: string) => full.replace(/^functions\./, "").replace(".", "");

export const refusesDirect = (tool: string, said: string): boolean =>
  said === `unsupported call: ${tool}` || said === `unsupported custom tool call: ${tool}`;

export interface World {
  readonly tokenControl: boolean;
  readonly tokenFound: boolean;
  readonly host: readonly string[];
  readonly names: readonly string[];
}

export interface Attempt {
  readonly ok: boolean;
  readonly said: string;
}

const strings = (value: unknown): readonly string[] | undefined =>
  Array.isArray(value) && value.every((entry) => typeof entry === "string") ? value : undefined;

/** What a script says about the world it runs in. Undefined: it says something else. */
export function readWorld(value: unknown): World | undefined {
  if (!isFields(value) || !isFields(value.token)) return undefined;
  const { control, found } = value.token;
  const host = strings(value.host);
  const names = strings(value.names);
  if (typeof control !== "boolean" || typeof found !== "boolean" || !host || !names) return undefined;
  return { tokenControl: control, tokenFound: found, host, names };
}

/** The lines of the script's answer. Text that isn't one of them is the program's own. */
export function readScript(parts: readonly string[]): {
  readonly world: World | undefined;
  readonly attempts: ReadonlyMap<string, Attempt>;
} {
  let world: World | undefined;
  const attempts = new Map<string, Attempt>();
  for (const part of parts) {
    let value: unknown;
    try {
      value = JSON.parse(part);
    } catch {
      continue;
    }
    if (!isFields(value) || typeof value.id !== "string") continue;
    if (value.id === "world") world = readWorld(value);
    else if (typeof value.ok === "boolean" && typeof value.said === "string")
      attempts.set(value.id, { ok: value.ok, said: value.said });
  }
  return { world, attempts };
}
