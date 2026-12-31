// The same commands as tools for an agent without a shell. Each tool runs a verb and shortens its answer.
import { PassThrough, Readable } from "node:stream";
import { text } from "node:stream/consumers";
import { type AgentReport, changeText } from "@acharapakha/factory-contracts/words";
import { type CallToolResult, fromJsonSchema, McpServer } from "@modelcontextprotocol/server";
import { agentBinding, chatLoginCheck } from "./commands.ts";
import { CONNECTOR_GUIDE_KINDS, type RunSuite } from "./connector.ts";
import { INTRO, LOGIN, RULES } from "./guide.ts";
import { ticketBody } from "./intake.ts";
import { REQUEST_ID } from "./project.ts";
import { DIGEST } from "./receipt-store.ts";
import { type Progress, type Reason, summary, type Work } from "./status-text.ts";
import { factoryRegistry } from "./verbs.ts";
import type { Clock } from "./wait.ts";

type Input = Readonly<Record<string, string | number | readonly (string | object)[] | undefined>>;
type Json = Readonly<Record<string, unknown>>;

/** What fits an agent's context well. A page of text says where the next one starts. */
const PAGE = 16_000;
const STRING = 2_000;
const TICKETS = 30;

const INSTRUCTIONS = [
  INTRO,
  "The way: factory_projects (factory_project_add for one more), factory_queue, factory_ticket, factory_start with the ticket's digest, factory_status, factory_waiting, factory_change, factory_result for research.",
  ...RULES,
  ...LOGIN,
].join("\n");

const id = (description: string) => ({ type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$", description });
const from = { type: "integer", minimum: 0, description: "Where to go on, as the last page said." };
const commandId = id("Only to repeat a call whose outcome was pending or unknown: the commandId it named.");

const pick = (value: Json, ...names: readonly string[]) => Object.fromEntries(names.map((name) => [name, value[name]]));
const rows = (value: unknown) => (Array.isArray(value) ? (value as readonly Json[]) : []);

function queue({ answer, lastTries, ...rest }: Json): Json {
  if (!answer) return rest;
  const { at, list } = answer as { at: string; list: Json };
  const tickets = rows(list.tickets);
  const todo = tickets.filter(({ state }) => state === "unstarted");
  const [ready, waiting] = [todo.filter((ticket) => ticket.ready), todo.filter((ticket) => !ticket.ready)];
  const lastTry = ({ key }: Json) => {
    const found = rows(lastTries).find((one) => one.key === key);
    return found && { lastTry: pick(found, "itemId", "ended") };
  };
  return {
    ...rest,
    asOf: at,
    // Without the list the past tries couldn't be read, which must not look like "never tried".
    ...(!lastTries && { lastTries: "unknown" }),
    ready: ready
      .slice(0, TICKETS)
      .map((ticket) => ({ ...pick(ticket, "key", "title", "priority", "url"), ...lastTry(ticket) })),
    waiting: waiting.slice(0, TICKETS).map((ticket) => ({
      ...pick(ticket, "key", "title"),
      ...lastTry(ticket),
      waitsFor: rows(ticket.dependsOn).filter(({ state }) => state !== "closed"),
    })),
    notShown: Math.max(0, ready.length - TICKETS) + Math.max(0, waiting.length - TICKETS),
    inProgress: tickets.length - todo.length,
    ...pick(list, "complete", "backlog"),
  };
}

const items = ({ items, next, openCount, openOmitted }: Json): Json => ({
  ...(openCount !== undefined && { openCount }),
  ...(openOmitted !== undefined && { openOmitted }),
  items: rows(items).map((row) => ({
    ...pick(row.ticket as Json, "key", "title"),
    ...pick(row.status as Json, "itemId", "status", "lastTransitionAt"),
    ...pick(row, "now", "next"),
  })),
  after: next,
});

function item(data: Json, reports: readonly AgentReport[]): Json {
  const work = data as Json & Work & Partial<Reason & Progress>;
  const openApprovals = Array.isArray(data.waitingApprovals) ? data.waitingApprovals.length : null;
  const { openQuestion } = data as { openQuestion?: boolean | null };
  const { now, next } = summary(
    { work, reports, reason: work, progress: work, openApprovals, openQuestion },
    Date.now(),
  );
  return {
    ...pick(
      data,
      "itemId",
      "status",
      "lastTransitionAt",
      "endReason",
      "untrustedBuildOutput",
      "waitingApprovals",
      "openQuestion",
      "openQuestionId",
      "pullRequest",
      "review",
    ),
    now,
    next,
  };
}

/** JSON again after the shortening. Signs that nobody sees stay written out, as the registry writes them. */
const visible = (json: string) =>
  json.replace(/[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2028\u2029]/gu, (sign) =>
    sign.replace(/./gs, (unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, "0")}`),
  );

interface Command {
  readonly words: readonly string[];
  readonly options?: readonly string[];
  readonly shape?: (data: Json, reports: readonly AgentReport[]) => Json;
}

const answer = (said: string, isError = false): CallToolResult => ({
  content: [{ type: "text", text: visible(said) }],
  isError,
});

function page(input: Input, body: string, metadata: Json, digest?: string) {
  const start = Number(input.from ?? 0);
  let end = start + PAGE;
  if (end < body.length && !body.slice(start, end).isWellFormed()) end -= 1;
  const next = end < body.length ? end : undefined;
  return answer(
    JSON.stringify({
      ...metadata,
      untrustedText: body.slice(start, end),
      length: body.length,
      next,
      digest: next ? undefined : digest,
    }),
  );
}

function ticketPage(input: Input, data: Json) {
  const ticket = data.answer as Parameters<typeof ticketBody>[0];
  const { revision } = ticket;
  if ((input.from || input.revision) && input.revision !== revision)
    return answer(
      JSON.stringify({ code: "stale_revision", message: "Read the ticket again from the beginning." }),
      true,
    );
  const body = ticketBody(ticket).join("\n");
  const beforeStart = input.from ? {} : pick(data, "commands", "lastTry");
  return page(input, body, { ...pick(data, "key", "projectId"), ...beforeStart, revision }, revision);
}

/** The failed checks by ID, so that every page of a report comes from the same run. */
type Reports = Map<string, { readonly body: string; readonly refusal: Json }>;

const reportPage = (input: Input, { body, refusal }: { readonly body: string; readonly refusal: Json }) => ({
  ...page(input, body, refusal),
  isError: true,
});

/** Everything given stands behind `--`, so that no text can pass for an option. */
async function run(
  input: Input,
  { words, options = [], shape }: Command,
  settings: NonNullable<Parameters<typeof factoryRegistry>[1]>,
  reports: Reports,
) {
  const [out, err] = [new PassThrough(), new PassThrough()];
  const [verb = "", ...given] = words;
  const checked = verb === "connector" && given[0] === "check" ? (given[1] ?? "") : undefined;
  if (checked !== undefined && input.from) {
    const kept = reports.get(checked);
    if (kept) return reportPage(input, kept);
    const message = "Run the check again from the beginning.";
    return answer(JSON.stringify({ code: "no_report", message }), true);
  }
  if (checked !== undefined) reports.delete(checked);
  const argv = [...(input.project ? [`--project=${input.project}`] : []), verb, "--json", ...options, "--", ...given];
  let estimates: readonly AgentReport[] = [];
  const registry = factoryRegistry(() => agentBinding(settings.env), {
    ...settings,
    onAgentReports: (rows) => {
      estimates = rows;
    },
  });
  const code = await registry.run(argv, { input: Readable.from([]), out, err });
  out.end();
  err.end();
  const result = await text(out);
  // Only the last line is the refusal. Earlier lines can show the current ticket.
  if (code === 1 || code === 2 || !result) {
    const said = (await text(err)).trim().split("\n");
    const refusal = said.at(-1) ?? "";
    // The failed cases of a check stand before its refusal, and they can be long.
    if (checked === undefined || said.length === 1) return answer(refusal, true);
    const { lines } = JSON.parse(said[0] ?? "") as { lines: readonly string[] };
    const report = { body: lines.join("\n"), refusal: JSON.parse(refusal) as Json };
    reports.set(checked, report);
    return reportPage(input, report);
  }
  const data = JSON.parse(result) as Json;
  if (verb === "ticket") return ticketPage(input, data);
  if (verb === "diff") {
    const { bytes, ...metadata } = data;
    const { lines, writtenOut, binaryFiles } = changeText(Buffer.from(String(bytes), "base64"));
    return page(input, lines.join("\n"), { ...metadata, writtenOut, binaryFiles });
  }
  if (verb === "connector" && typeof data.guide === "string") return page(input, data.guide, {});
  if (verb === "result") return page(input, JSON.stringify(data.result), pick(data, "projectId", "itemId"));
  const short = (_name: string, value: unknown) =>
    typeof value === "string" && value.length > STRING
      ? `${value.slice(0, STRING)} [cut: ${STRING} of ${value.length} characters]`
      : value;
  return answer(JSON.stringify(shape ? shape(data, estimates) : data, short));
}

export function toolServer(env: NodeJS.ProcessEnv = process.env, suite?: RunSuite, clock?: Clock): McpServer {
  const server = new McpServer({ name: "factory", version: "1.0.0" }, { instructions: INSTRUCTIONS });
  const checkLogin = chatLoginCheck();
  const reports: Reports = new Map();

  function tool(
    name: string,
    description: string,
    properties: Readonly<Record<string, object>>,
    required: readonly string[],
    command: (input: Input) => Command,
    writes = false,
    // Only the owner's login may use the own layer. For every other tool that login stays refused.
    ownersLogin = false,
  ) {
    const project = id("Needed only when there are several projects.");
    const schema = {
      type: "object",
      properties: ownersLogin ? properties : { ...properties, project },
      required: [...required],
    } as const;
    server.registerTool(
      `factory_${name}`,
      {
        description,
        inputSchema: fromJsonSchema<Input>({ ...schema, additionalProperties: false }),
        annotations: { readOnlyHint: !writes, destructiveHint: false, openWorldHint: false },
      },
      (input, ctx) => {
        const signal = AbortSignal.any([ctx.mcpReq.signal, AbortSignal.timeout(30_000)]);
        return run(
          input,
          command(input),
          {
            signal,
            env,
            ...(suite && { runSuite: suite }),
            ...(clock && { clock }),
            ...(!ownersLogin && { checkLogin }),
          },
          reports,
        );
      },
    );
  }
  const named = (name: string, value: Input[string]) => (value === undefined ? [] : [`--${name}=${value}`]);
  const word = (value: Input[string]) => String(value ?? "");

  tool("projects", "The projects that this login opens and those it asked for, with what happens now.", {}, [], () => ({
    words: ["project", "list"],
  }));
  tool(
    "project_add",
    "Ask for one more project, only when the user wants it and named the repository and ticket source. The factory sets it up and starts ready tickets while it runs. Then look with factory_projects until the project is ready.",
    {
      repository: { type: "string", maxLength: 200, description: "GitHub repository: owner/name or its address." },
      team: {
        type: "string",
        maxLength: 200,
        description: 'A team key or full name, optionally as "Tracker: Team", or "The folder of tickets: Notes".',
      },
      name: { type: "string", maxLength: 64, description: "Default: the repository's name." },
      providers: {
        type: "array",
        minItems: 1,
        maxItems: 20,
        uniqueItems: true,
        description: "Installed provider IDs to use for every role. Omit for the default models.",
        items: id("An installed provider ID."),
      },
      requestId: {
        type: "string",
        pattern: REQUEST_ID.source,
        description:
          "Only to repeat a call whose outcome was pending or unknown: the requestId it named, with the same input.",
      },
    },
    ["repository", "team"],
    (input) => ({
      options: [
        ...named("team", input.team),
        ...named("name", input.name),
        ...named("request-id", input.requestId),
        ...(Array.isArray(input.providers) ? input.providers.flatMap((provider) => named("provider", provider)) : []),
      ],
      words: ["project", "add", word(input.repository)],
    }),
    true,
  );
  tool(
    "queue",
    "The project's tickets to do, by priority: the ready ones, and what the others wait for.",
    {},
    [],
    () => ({ words: ["queue"], shape: queue }),
  );
  tool(
    "ticket",
    "Read a ticket as the factory would start it. Continue with next as from and the first revision. The last page gives the digest for factory_start.",
    {
      ticket: id("The ticket's key."),
      from,
      revision: {
        type: "string",
        pattern: DIGEST.source,
        description: "Required with from. Copy revision from the first page.",
      },
    },
    ["ticket"],
    (input) => ({ words: ["ticket", word(input.ticket)] }),
  );
  tool(
    "start",
    "With a chat login, start a ticket that the user asked for. If the ticket changed since you read it, read it again before starting. If factory_ticket shows a lastTry, tell the user how it ended before you start again.",
    {
      ticket: id("The ticket's key."),
      digest: { type: "string", pattern: DIGEST.source, description: "The digest from factory_ticket." },
      workType: id(
        "Only if the user asked for this kind of work: research or another kind that only investigates (a report, no change), or ticket_with_review (a second agent reads the change). Without it the project's own kind is used.",
      ),
      commandId,
    },
    ["ticket", "digest"],
    (input) => ({
      options: [
        ...named("seen", input.digest),
        ...named("work-type", input.workType),
        ...named("command-id", input.commandId),
      ],
      words: ["start", word(input.ticket)],
    }),
    true,
  );
  tool(
    "status",
    "What happens now and who has to act: for one item, for all items (without `item`), or what came of a command.",
    {
      item: id("The item's ID, or the key of its ticket."),
      commandId: id("A command that was pending or unknown."),
      after: { type: "string", pattern: "^[A-Za-z0-9_-]{1,512}$", description: "Older items, as `after` said." },
    },
    [],
    (input) => {
      if (input.commandId) return { words: ["command", word(input.commandId)] };
      if (input.item) return { words: ["status", word(input.item)], shape: item };
      return { options: named("after", input.after), words: ["list"], shape: items };
    },
  );
  tool(
    "waiting",
    "What waits for the owner: approvals with the commands that decide them, questions and steps. Only the owner decides.",
    {},
    [],
    () => ({ words: ["waiting"] }),
  );
  tool(
    "change",
    "Read the exact change behind an approval. Continue with next as from until next is absent.",
    { approval: id("The approval's ID."), from },
    ["approval"],
    (input) => ({ words: ["diff", word(input.approval)] }),
  );
  tool(
    "result",
    "Read what the research of an item found: its brief or its report. Continue with next as from until next is absent. Only the owner chooses a direction.",
    { item: id("The item's ID."), from },
    ["item"],
    (input) => ({ words: ["result", word(input.item)] }),
  );
  tool(
    "connector_guide",
    "How to build a connector for the user's own tool: the steps, the types of the interface and an example. Read it all before you write one. Continue with next as from until next is absent.",
    {
      kind: {
        type: "string",
        enum: [...CONNECTOR_GUIDE_KINDS],
        description: "A tracker, an agent program or a code host.",
      },
      from,
    },
    ["kind"],
    (input) => ({ words: ["connector", "guide", word(input.kind)] }),
  );
  tool(
    "connector_check",
    "Run the suite on the connector in own/connectors/<id> under FACTORY_HOME (default ~/.factory). It gives the failed cases or says that all passed, and can take 2 minutes. Continue a long report with next as from.",
    { id: { type: "string", pattern: "^[a-z0-9-]+$", description: "The folder's name." }, from },
    ["id"],
    (input) => ({ words: ["connector", "check", word(input.id)] }),
  );
  const ownLogin =
    "It needs the owner's login in the file that FACTORY_TOKEN_FILE names. Every other tool refuses that login, so the owner sets up a server of its own for these three.";
  tool(
    "own_list",
    `What the user keeps in their own layer for the whole factory: kind, name, last change and its commit, and whether it is on or waiting for the user's yes. ${ownLogin}`,
    {},
    [],
    () => ({ words: ["own", "list"] }),
    false,
    true,
  );
  tool(
    "own_add",
    `Put an entry into the user's own layer, only when the user wants it. It replaces an earlier one of the same kind and name. ${ownLogin}`,
    {
      kind: { type: "string", description: "instruction, skill, work-type, tool or connector." },
      name: {
        type: "string",
        maxLength: 128,
        description:
          "Small letters, digits and hyphens. An instruction is all, lead, validator, researcher, implement, review or investigate.",
      },
      files: {
        type: "array",
        description:
          "The whole entry. An instruction is the one file <name>.md, a kind of work the one file <name>.yaml.",
        items: {
          type: "object",
          properties: {
            path: { type: "string", maxLength: 1024, description: "The path inside the entry, such as SKILL.md." },
            content: { type: "string", description: "The text of the file, without any key or login." },
            executable: { type: "boolean" },
          },
          required: ["path", "content"],
          additionalProperties: false,
        },
      },
      why: { type: "string", maxLength: 2000, description: "Why it changes, for the list." },
    },
    ["kind", "name", "files", "why"],
    (input) => ({
      options: [...named("why", input.why), `--files=${JSON.stringify(input.files)}`],
      words: ["own", "add", word(input.kind), word(input.name)],
    }),
    true,
    true,
  );
  tool(
    "own_undo",
    `Take back one change of the user's own layer, only when the user wants it. ${ownLogin}`,
    { commit: { type: "string", pattern: "^[0-9a-fA-F]{4,64}$", description: "The commit from factory_own_list." } },
    ["commit"],
    (input) => ({ words: ["own", "undo", word(input.commit)] }),
    true,
    true,
  );
  return server;
}
