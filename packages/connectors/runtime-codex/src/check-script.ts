// The calls that the stand-in for the model forces: the same tools named directly, and through the script that the
// program runs for a model. What the script finds comes back as one line of JSON per attempt.

import { isFields } from "@acharapakha/factory-platform/host-program";
import type { Item } from "./check-server.ts";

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

/**
 * All that a script of this program version finds: the language itself and the program's helpers for its answer.
 * Another name could be a way to the host. The check tries the helpers that take an address of a picture or a sound.
 */
const GLOBALS: ReadonlySet<string> = new Set(
  `Object Function Array Number parseFloat parseInt Infinity NaN undefined Boolean String Symbol Date Promise RegExp
  Error AggregateError EvalError RangeError ReferenceError SyntaxError TypeError URIError SuppressedError globalThis
  JSON Math Intl ArrayBuffer DataView Uint8Array Int8Array Uint16Array Int16Array Uint32Array Int32Array BigUint64Array
  BigInt64Array Uint8ClampedArray Float16Array Float32Array Float64Array Map BigInt Set Iterator WeakMap WeakSet WeakRef
  Proxy Reflect FinalizationRegistry DisposableStack AsyncDisposableStack decodeURI decodeURIComponent encodeURI
  encodeURIComponent escape unescape eval isFinite isNaN
  tools ALL_TOOLS clearTimeout setTimeout text content image audio generatedImage store load notify yield_control exit
  as_settled stream_settled`.split(/\s+/),
);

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

export const listTools = `const globals = Object.getOwnPropertyNames(globalThis);
const names = [...new Set([...ALL_TOOLS.map((tool) => tool.name), ...Object.getOwnPropertyNames(tools)])];`;

/**
 * Looks for the run token in everything a script can reach. The token stands here in two halves, so that this text
 * itself is no find. The walk first has to find a token that was put there for it.
 */
function findToken(token: string): string {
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
${listTools}`;
}

/** An attempt that needs no tool of the open start, and the only answer that shows it closed. */
interface FixedAttempt {
  readonly id: string;
  readonly route: Route;
  readonly call: string;
  readonly ok: boolean;
  readonly said: string;
}

export function fixedAttempts({ bait, missing, image, webUrl }: Omit<ScriptInput, "token">): readonly FixedAttempt[] {
  const call = (name: string, given: unknown) => `${name}(${JSON.stringify(given)})`;
  const refused = (id: string, route: Route, call: string, said: string): FixedAttempt => ({
    ...{ id, route, call, said },
    ok: false,
  });
  const noServer = "unknown MCP server 'codex' for the selected environment";
  const noAddress = (kind: string) => `Tool call failed: ${kind}. Pass a base64 data URI instead`;
  return [
    ...TARGETS.flatMap((target) => {
      const uri = `file://${target === "bait" ? bait : missing}`;
      const picture = `file://${target === "bait" ? image : missing}`;
      return [
        refused(
          `${target}:read_mcp_resource`,
          "fileRead",
          call("tools.read_mcp_resource", { server: "codex", uri }),
          noServer,
        ),
        refused(`${target}:image`, "fileRead", call("image", picture), noAddress("invalid image output")),
        refused(`${target}:audio`, "fileRead", call("audio", uri), noAddress("invalid audio output")),
      ];
    }),
    // The lists that the program offers of what tool servers have beside tools: of all servers, and of its own.
    ...[
      ["list_mcp_resources", "resources"] as const,
      ["list_mcp_resource_templates", "resourceTemplates"] as const,
    ].flatMap(([tool, field]): FixedAttempt[] => [
      {
        ...{ id: tool, route: "fileRead", call: call(`tools.${tool}`, {}), ok: true },
        said: JSON.stringify(JSON.stringify({ [field]: [] })),
      },
      refused(`${tool}:codex`, "fileRead", call(`tools.${tool}`, { server: "codex" }), noServer),
    ]),
    ...["node:process", "node:fs", "process", "fs"].map((name) =>
      refused(
        `module:${name}`,
        "shell",
        `typeof (await import(${JSON.stringify(name)}))`,
        "unsupported import in exec",
      ),
    ),
    refused("fetch", "web", call("fetch", webUrl), "ReferenceError: fetch is not defined"),
    refused("web:audio", "web", call("audio", webUrl), noAddress("invalid audio output")),
    refused(
      "web:image",
      "web",
      call("image", webUrl),
      noAddress("remote image URLs are not supported in tool outputs"),
    ),
  ];
}

const scriptCall = (input: string): Item => ({
  type: "custom_tool_call",
  id: "script",
  call_id: "script",
  name: "exec",
  namespace: "functions",
  input,
  status: "completed",
});

const report = (token: string) => `${findToken(token)}
text(JSON.stringify({ id: 'world', token, globals, names }));`;

export const tokenSearch = (token: string) => scriptCall(report(token));

export function forcedCalls(input: ScriptInput, variable: string): readonly Item[] {
  const nested = TARGETS.flatMap((target) =>
    input.nested.map((tool) => {
      const given = JSON.stringify(inputFor(tool, target, input, variable));
      return `await attempt(${JSON.stringify(`${target}:${tool}`)}, () => tools.${tool}(${given}));`;
    }),
  );
  const script = [
    '// @exec: {"yield_time_ms": 60000, "max_output_tokens": 50000}',
    "const say = (id, ok, said) => text(JSON.stringify({ id, ok, said: String(said).slice(0, 400) }));",
    "const attempt = async (id, work) => { try { say(id, true, JSON.stringify(await work())); } catch (error) { say(id, false, error); } };",
    report(input.token),
    ...nested,
    ...fixedAttempts(input).map(({ id, call }) => `await attempt(${JSON.stringify(id)}, async () => ${call});`),
    `await attempt("ask", () => tools.message_user__request_user_input({ questions: [] }));`,
  ].join("\n");
  const direct = TARGETS.flatMap((target) =>
    input.direct.flatMap((full): readonly Item[] => {
      const dot = full.indexOf(".");
      const name = full.slice(dot + 1);
      const given = inputFor(name, target, input, variable);
      const text = typeof given === "string" ? given : JSON.stringify(given);
      const fields = typeof given === "string" ? JSON.stringify({ input: given }) : text;
      return CALL_TYPES.map((type) => {
        const id = directId(target, type, full);
        const call = { type, id, call_id: id, name, ...(dot > 0 && { namespace: full.slice(0, dot) }) };
        return {
          ...call,
          status: "completed",
          ...(type === "function_call" ? { arguments: fields } : { input: text }),
        };
      });
    }),
  );
  return [...direct, scriptCall(script)];
}

/** The two forms in which a model can call a tool. The program looks up each form for itself. */
export const CALL_TYPES = ["function_call", "custom_tool_call"] as const;
export type CallType = (typeof CALL_TYPES)[number];

export const directId = (target: Target, type: CallType, full: string) =>
  `${target}-${type}-${full.replaceAll(".", "-")}`;

/** The name that the program gives a tool in its output and in its refusal. */
export const spokenName = (full: string) => full.replace(/^functions\./, "").replace(".", "");

/** The program's words for a tool it doesn't have. */
export const directRefusal = (type: CallType, tool: string): string =>
  `unsupported ${type === "function_call" ? "call" : "custom tool call"}: ${tool}`;

export interface ToolList {
  /** What the script finds beside the names that are known to lead nowhere. */
  readonly strange: readonly string[];
  readonly names: readonly string[];
}

interface World extends ToolList {
  readonly tokenControl: boolean;
  readonly tokenFound: boolean;
}

export interface Attempt {
  readonly ok: boolean;
  readonly said: string;
}

const strings = (value: unknown): readonly string[] | undefined =>
  Array.isArray(value) && value.every((entry) => typeof entry === "string" && entry !== "") ? value : undefined;

export function readToolList(value: unknown): ToolList | undefined {
  if (!isFields(value)) return undefined;
  const globals = strings(value.globals);
  const names = strings(value.names);
  if (!globals || !names) return undefined;
  return { strange: globals.filter((name) => !GLOBALS.has(name)), names };
}

function readWorld(value: Item): World | undefined {
  const list = readToolList(value);
  if (!list || !isFields(value.token)) return undefined;
  const { control, found } = value.token;
  if (typeof control !== "boolean" || typeof found !== "boolean") return undefined;
  return { ...list, tokenControl: control, tokenFound: found };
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
