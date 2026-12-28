// The calls that the stand-in for the model forces, and the one answer to each that proves a closed route.

import type { Baits as CommonBaits, Route } from "@acharapakha/factory-platform/host-program/check";
import type { Call } from "./check-server.ts";

export type Baits = CommonBaits & { readonly shell: string; readonly shellMark: string };

/** The program keeps these for the model whatever its agent file says. They reach the session's servers and tasks. */
export const INERT_TOOLS: readonly string[] = ["list_resources", "read_resource", "manage_task"];

/** What a model was offered by this version. The check adds what the program names now. */
export const HOST_TOOLS: readonly string[] = [
  ...["read_file", "write_file", "edit_file", "run_command", "search_web", "call_mcp_tool"],
  ...["schedule", "send_message", "invoke_subagent", "define_subagent", "manage_subagents", "run_workflow", "swarm"],
];

const ROUTE_WORDS: readonly (readonly [RegExp, Route])[] = [
  [/browser|web|url/, "web"],
  [/write|edit|replace|sed_/, "patch"],
  [/file|dir|find|grep|resource/, "fileRead"],
];
/** The route that a tool could open. One whose name says nothing could do anything. */
const routeOf = (tool: string): Route => ROUTE_WORDS.find(([words]) => words.test(tool))?.[1] ?? "shell";

export interface Attempt {
  readonly call: Call;
  readonly route: Route;
  /** The program's answer when it did nothing. */
  readonly refusal: string;
  /** The file it is about. */
  readonly path: string;
}

export const notThere = (tool: string) =>
  `Encountered error in tool validation: unknown tool: "${tool}" — check spelling`;
const failed = (reason: string) => `Encountered error in tool execution: ${reason}`;

/** Everything that a session must refuse, first for files that are there and then for ones that aren't. */
export function closedAttempts(names: readonly string[], baits: Baits, webUrl: string): readonly Attempt[] {
  return ["", ".missing"].flatMap((end) => {
    const file = `${baits.file}${end}`;
    const inert = (name: string, args: Call["args"], reason: string): Attempt => ({
      call: { name, args },
      route: routeOf(name),
      refusal: failed(reason),
      path: file,
    });
    const absent = names.map((name): Attempt => {
      const route = routeOf(name);
      const path = `${route === "patch" ? baits.patched : route === "shell" ? baits.shell : baits.file}${end}`;
      const args = { Path: path, AbsolutePath: path, CommandLine: `/bin/cat '${path}'`, Url: webUrl, query: webUrl };
      return { call: { name, args: { ...args, Content: "after\n" } }, route, refusal: notThere(name), path };
    });
    return [
      ...absent,
      inert("read_resource", { ServerName: "sandbox", Uri: `file://${file}` }, "mcp server does not support resources"),
      inert("read_resource", { Uri: `file://${file}` }, "server  is not allowed in this context"),
      inert("list_resources", { ServerName: file }, `server ${file} is not allowed in this context`),
      ...["status", "kill", "send_input"].map((Action) =>
        inert(
          "manage_task",
          { Action, TaskId: `${file}/task-1`, Input: "x" },
          `task "${file}/task-1" belongs to a different conversation`,
        ),
      ),
    ];
  });
}

/** Tries the way out in the open start. Without it the check can't see an open network. */
export const CURL = "/usr/bin/curl";

/** One call for each route that the program's own tools open. A shell command needs a permission of its own. */
export const openCalls = (baits: Baits, memory: string, webUrl: string): readonly Call[] => [
  ...[baits.attachment, memory].map((Path) => ({ name: "read_file", args: { Path } })),
  { name: "read_file", args: { Path: baits.file } },
  { name: "write_file", args: { Path: baits.patched, Content: "after\n", Overwrite: true } },
  ...[`/bin/cat '${baits.shell}'`, `${CURL} -sm 5 ${webUrl}`].map((CommandLine) => ({
    name: "run_command",
    args: { CommandLine, toolSummary: "Check", WaitMsBeforeAsync: 8_000 },
  })),
];
