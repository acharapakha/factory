// The same commands as tools for an agent without a shell. Each tool runs a verb and shortens its answer.
import { PassThrough, Readable } from "node:stream";
import { text } from "node:stream/consumers";
import { type CallToolResult, fromJsonSchema, McpServer } from "@modelcontextprotocol/server";
import { INTRO, LOGIN, RULES } from "./guide.ts";
import type { createRegistry } from "./index.ts";

type Registry = ReturnType<typeof createRegistry>;
type Input = Readonly<Record<string, string | number | undefined>>;
type Json = Readonly<Record<string, unknown>>;

/** What fits an agent's context well. A page of text says where the next one starts. */
const PAGE = 16_000;
const STRING = 2_000;
const TICKETS = 30;

const INSTRUCTIONS = [
  INTRO,
  "The way: factory_projects, factory_queue, factory_ticket, factory_start with the ticket's digest, factory_status, factory_waiting, factory_change.",
  ...RULES,
  ...LOGIN,
].join("\n");

const id = (description: string) => ({ type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$", description });
const from = { type: "integer", minimum: 0, description: "Where to go on, as the last page said." };
const commandId = id("Only to repeat a call whose outcome was pending or unknown: the commandId it named.");

const pick = (value: Json, ...names: readonly string[]) => Object.fromEntries(names.map((name) => [name, value[name]]));
const rows = (value: unknown) => (Array.isArray(value) ? (value as readonly Json[]) : []);

function queue({ answer, ...rest }: Json): Json {
  if (!answer) return rest;
  const { at, list } = answer as { at: string; list: Json };
  const tickets = rows(list.tickets);
  const todo = tickets.filter(({ state }) => state === "unstarted");
  const [ready, waiting] = [todo.filter((ticket) => ticket.ready), todo.filter((ticket) => !ticket.ready)];
  return {
    ...rest,
    asOf: at,
    ready: ready.slice(0, TICKETS).map((ticket) => pick(ticket, "key", "title", "priority", "url")),
    waiting: waiting.slice(0, TICKETS).map((ticket) => ({
      ...pick(ticket, "key", "title"),
      waitsFor: rows(ticket.dependsOn).filter(({ state }) => state !== "closed"),
    })),
    notShown: Math.max(0, ready.length - TICKETS) + Math.max(0, waiting.length - TICKETS),
    inProgress: tickets.length - todo.length,
    ...pick(list, "complete", "backlog"),
  };
}

const items = ({ items, next }: Json): Json => ({
  items: rows(items).map((row) => ({
    ...pick(row.ticket as Json, "key", "title"),
    ...pick(row.status as Json, "itemId", "status", "lastTransitionAt"),
    ...pick(row, "now", "next"),
  })),
  after: next,
});

const item = (data: Json): Json =>
  pick(
    data,
    ...["itemId", "status", "now", "next", "lastTransitionAt", "endReason"],
    ...["waitingApprovals", "openQuestionId", "pullRequest", "review"],
  );

/** JSON again after the shortening. Signs that nobody sees stay written out, as the registry writes them. */
const visible = (json: string) =>
  json.replace(/[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2028\u2029]/gu, (sign) =>
    sign.replace(/./gs, (unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, "0")}`),
  );

const same = (data: Json) => data;

export function toolServer(registry: Registry): McpServer {
  const server = new McpServer({ name: "factory", version: "1.0.0" }, { instructions: INSTRUCTIONS });

  /** Everything given stands behind `--`, so that no text can pass for an option. */
  async function run(project: Input[string], options: readonly string[], words: readonly string[]) {
    const [out, err] = [new PassThrough(), new PassThrough()];
    const [verb = "", ...given] = words;
    const argv = [...(project ? [`--project=${project}`] : []), verb, ...options, "--", ...given];
    const code = await registry.run(argv, { input: Readable.from([]), out, err });
    out.end();
    err.end();
    return { failed: code === 1 || code === 2, out: await text(out), err: await text(err) };
  }

  const answer = (said: string, isError = false): CallToolResult => ({
    content: [{ type: "text", text: said }],
    isError,
  });
  /** Lines before the last one show how something reads now, which a tool of its own does here. */
  const failure = (err: string) => answer(err.trim().split("\n").at(-1) ?? "", true);

  async function json(input: Input, options: readonly string[], words: readonly string[], shape = same) {
    const { failed, out, err } = await run(input.project, ["--json", ...options], words);
    if (failed || !out) return failure(err);
    const short = (_name: string, value: unknown) =>
      typeof value === "string" && value.length > STRING
        ? `${value.slice(0, STRING)} [cut: ${STRING} of ${value.length} characters]`
        : value;
    return answer(visible(JSON.stringify(shape(JSON.parse(out) as Json), short)));
  }

  async function page(input: Input, words: readonly string[]) {
    const { failed, out } = await run(input.project, [], words);
    // Asked again as JSON for the code of the refusal.
    if (failed) return json(input, [], words);
    const start = Number(input.from ?? 0);
    const end = start + PAGE;
    if (end >= out.length) return answer(out.slice(start));
    return answer(
      `${out.slice(start, end)}\n[Not the end: ${end} of ${out.length} characters. Go on with from: ${end}]`,
    );
  }

  function tool(
    name: string,
    description: string,
    properties: Readonly<Record<string, object>>,
    required: readonly string[],
    call: (input: Input) => Promise<CallToolResult>,
    writes = false,
  ) {
    const project = id("Needed only when there are several projects.");
    const schema = { type: "object", properties: { ...properties, project }, required: [...required] } as const;
    server.registerTool(
      `factory_${name}`,
      {
        description,
        inputSchema: fromJsonSchema<Input>({ ...schema, additionalProperties: false }),
        annotations: { readOnlyHint: !writes, destructiveHint: false, openWorldHint: false },
      },
      call,
    );
  }
  const named = (name: string, value: Input[string]) => (value === undefined ? [] : [`--${name}=${value}`]);
  const word = (value: Input[string]) => String(value ?? "");

  tool("projects", "The projects that this login opens.", {}, [], (input) => json(input, [], ["project", "list"]));
  tool(
    "queue",
    "The project's tickets to do, by priority: the ready ones, and what the others wait for.",
    {},
    [],
    (input) => json(input, [], ["queue"], queue),
  );
  tool(
    "ticket",
    "Read a ticket as the factory would start it. Its last line is the digest that factory_start needs.",
    { ticket: id("The ticket's key."), from },
    ["ticket"],
    (input) => page(input, ["ticket", word(input.ticket)]),
  );
  tool(
    "start",
    "Start the work on a ticket that the user asked for. A program's own login can't do this yet: then don't call it, and ask the owner to start the ticket. Refused if its text changed since you read it.",
    {
      ticket: id("The ticket's key."),
      digest: { type: "string", pattern: "^sha256:[a-f0-9]{64}$", description: "The digest from factory_ticket." },
      commandId,
    },
    ["ticket", "digest"],
    (input) =>
      json(
        input,
        [...named("seen", input.digest), ...named("command-id", input.commandId)],
        ["start", word(input.ticket)],
      ),
    true,
  );
  tool(
    "status",
    "What happens now and who has to act: for one item, for all items (without `item`), or what came of a command.",
    {
      item: id("The item's ID."),
      commandId: id("A command that was pending or unknown."),
      after: { type: "string", pattern: "^[A-Za-z0-9_-]{1,512}$", description: "Older items, as `after` said." },
    },
    [],
    (input) => {
      if (input.commandId) return json(input, [], ["command", word(input.commandId)]);
      if (input.item) return json(input, [], ["status", word(input.item)], item);
      return json(input, named("after", input.after), ["list"], items);
    },
  );
  tool(
    "waiting",
    "What waits for the owner: approvals with the commands that decide them, questions and steps. Only the owner decides.",
    {},
    [],
    (input) => json(input, [], ["waiting"]),
  );
  tool(
    "change",
    "Read the exact change behind an approval. The last line says that it ends.",
    { approval: id("The approval's ID."), from },
    ["approval"],
    (input) => page(input, ["diff", word(input.approval)]),
  );
  tool(
    "remark",
    "Give the agent that writes an item's change a remark. It reads it at its next turn.",
    { item: id("The item's ID."), text: { type: "string", minLength: 1, maxLength: 65_536 }, commandId },
    ["item", "text"],
    (input) => json(input, named("command-id", input.commandId), ["steer", word(input.item), word(input.text)]),
    true,
  );
  return server;
}
