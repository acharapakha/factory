// The owner's command from a saved research report to tickets. Without a digest it only shows them; with the digest
// that it showed, it creates them in Linear and sets their order. See PLAN.md.

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import type { WorkSource } from "@acharapakha/factory-ports/work-source";
import { ID } from "../src/answers.ts";
import {
  type CreatedTicket,
  type LinearAgentOptions,
  linearAgentWorkSource,
  previewTicketList,
  publishPlan,
  readTicketList,
} from "../src/index.ts";

const USAGE =
  "Use: create-tickets.ts <report.json> --connector linear:agent:<organization ID>:<name> --team <team ID> " +
  "[--project <Linear project ID>] [--todo] [--retry <key>]... [--seen <digest>]";
const CONNECTOR = /^linear:agent:([A-Za-z0-9_-]{1,64}):([A-Za-z0-9_-]{1,64})$/;

export type Target = Omit<LinearAgentOptions, "agent">;
export interface CommandIo {
  readonly env: NodeJS.ProcessEnv;
  readonly print: (line: string) => void;
  /** Makes the source that is written to. */
  readonly open: (target: Target, env: NodeJS.ProcessEnv) => WorkSource & { dispose(): Promise<void> };
}

/** The Claude program and the plugin with Linear's server, as `apps/api` reads them: a connector may not import it. */
function agentSettings(env: NodeJS.ProcessEnv): LinearAgentOptions["agent"] {
  const { FACTORY_CLAUDE_PROGRAM: executable, FACTORY_LINEAR_PLUGIN: pluginDir } = env;
  if (!executable || !pluginDir) throw new Error("Set FACTORY_CLAUDE_PROGRAM and FACTORY_LINEAR_PLUGIN");
  const file = join(pluginDir, ".mcp.json");
  const { mcpServers = {} } = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  const server = Object.entries<{ url?: string }>(mcpServers).find(
    ([, { url }]) => url === "https://mcp.linear.app/mcp",
  )?.[0];
  const { name: plugin } = JSON.parse(readFileSync(join(pluginDir, ".claude-plugin/plugin.json"), "utf8"));
  if (!server || typeof plugin !== "string")
    throw new Error("FACTORY_LINEAR_PLUGIN must be the folder of a Claude plugin with Linear's server");
  return { executable, pluginDir, plugin, server };
}

export const openLinear: CommandIo["open"] = (target, env) =>
  linearAgentWorkSource({ ...target, agent: agentSettings(env) });

function parseCommand(argv: readonly string[]) {
  try {
    const { values, positionals } = parseArgs({
      args: [...argv],
      allowPositionals: true,
      options: {
        connector: { type: "string" },
        team: { type: "string" },
        project: { type: "string" },
        todo: { type: "boolean", default: false },
        retry: { type: "string", multiple: true, default: [] },
        seen: { type: "string" },
      },
    });
    const [file, ...more] = positionals;
    const { connector = "", team = "", project, todo, retry, seen } = values;
    const [, id, slug] = CONNECTOR.exec(connector) ?? [];
    if (!file || more.length > 0 || !id || !slug || !ID.test(team) || project === "") return undefined;
    return { file, connector, organization: { id, slug }, team, project, todo, retry, seen };
  } catch {
    return undefined;
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Takes the item and the findings from the saved answer of `factory result <item> --json`. */
function readReport(file: string): { itemId: string; findings: string } | { problem: string } {
  const unreadable = { problem: "The file can't be read as a saved research result" };
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return unreadable;
  }
  if (!isObject(value) || !isObject(value.result)) return unreadable;
  const { itemId, result } = value;
  if (typeof itemId !== "string" || itemId === "") return unreadable;
  if (result.variant !== "report")
    return { problem: `The result is not a report, its variant is ${JSON.stringify(result.variant) ?? "missing"}` };
  const body = isObject(result.report) ? result.report.body : undefined;
  if (!isObject(body) || typeof body.findings !== "string") return unreadable;
  return { itemId, findings: body.findings };
}

const line = ({ key, identifier, differs }: CreatedTicket): string =>
  `${key} ${identifier}${differs.length > 0 ? ` (differs: ${differs.join(", ")})` : ""}`;
const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export async function createTicketsCommand(argv: readonly string[], { env, print, open }: CommandIo): Promise<number> {
  const command = parseCommand(argv);
  if (!command) {
    print(USAGE);
    return 2;
  }
  const { file, connector, organization, team, project, todo, retry, seen } = command;
  const report = readReport(file);
  if ("problem" in report) {
    print(report.problem);
    return 1;
  }
  const list = readTicketList(report.findings);
  if (!list.ok) {
    for (const problem of list.problems) print(problem);
    return 1;
  }
  const { tickets } = list;
  // A yes is to this list for this target: another team, project or state needs a new one.
  const approval = JSON.stringify([list.digest, report.itemId, connector, team, project ?? null, todo]);
  const digest = `sha256:${createHash("sha256").update(approval).digest("hex")}`;
  if (seen === undefined) {
    print(previewTicketList(tickets, digest));
    print("");
    print(`Team: ${team}`);
    if (project !== undefined) print(`Project: ${JSON.stringify(project)}`);
    print(todo ? "They go to the to-do state. The factory can start them by itself." : "They stay in the backlog.");
    print(`Create them with: --seen ${digest}`);
    return 0;
  }
  if (seen !== digest) {
    print("The list or the target has changed since it was shown. Run the command without --seen and read it again.");
    return 1;
  }

  let source: ReturnType<CommandIo["open"]>;
  try {
    source = open({ instanceId: connector, organization, allowedTeamIds: [team] }, env);
  } catch (error) {
    print(message(error));
    return 1;
  }
  try {
    const published = await publishPlan({
      source,
      text: report.findings,
      planId: report.itemId,
      teamId: team,
      ...(project === undefined ? {} : { projectId: project }),
      journalFile: `${file}.tickets.json`,
      todo,
      retry,
      onCreated: (created) => {
        for (const ticket of created) print(line(ticket));
      },
    });
    if (!published.ok && published.step === "list") {
      for (const problem of published.problems) print(problem);
      return 1;
    }
    if (!published.ok && published.step === "create") {
      print(JSON.stringify(published.reason));
      return 1;
    }
    if (published.kept.length > 0) print(`Kept where they are: ${published.kept.join(", ")}`);
    for (const { key, differs } of published.changed ?? [])
      print(`${key} was changed after its creation and stays in the backlog (differs: ${differs.join(", ")})`);
    if (!published.ok) {
      print(`Links set: ${published.links}. In the to-do state: ${published.moved.join(", ") || "none"}.`);
      print(JSON.stringify(published.reason));
      return 1;
    }
    return 0;
  } catch (error) {
    print(JSON.stringify(message(error)));
    return 1;
  } finally {
    await source.dispose();
  }
}

if (import.meta.main) {
  process.exitCode = await createTicketsCommand(process.argv.slice(2), {
    env: process.env,
    print: (text) => console.log(text),
    open: openLinear,
  });
}
