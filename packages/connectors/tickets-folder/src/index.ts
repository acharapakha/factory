// Work-source connector that reads tickets from a folder of Markdown files. It never writes.

import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import type {
  IssueFacts,
  QueueDependency,
  QueueReader,
  WorkSource,
  WorkSourceError,
  WorkSourceIssue,
  WorkSourceRelation,
  WorkSourceResult,
} from "@acharapakha/factory-ports/work-source";
import { lexer, type Tokens } from "marked";
import { parseDocument } from "yaml";

export interface TicketsFolderOptions {
  /** Absolute path of the folder with the files. */
  readonly folder: string;
  /** The connection is `folder:<name>`, its team `<name>` and its ticket `12.md` `<NAME>-12` in capitals. */
  readonly name: string;
  /** Gets one sentence for each file that the queue can't read as a ticket. */
  readonly report: (sentence: string) => void;
}

const NAME = /^[A-Za-z][A-Za-z0-9]{0,15}$/;
const NUMBER = /^[1-9]\d{0,8}$/;
const MAX_BYTES = 65_536;
/** What one answer about the queue can hold. */
const MAX_TICKETS = 500;
const MAX_BLOCKERS = 100;
const HEAD = /^---[ \t]*\r?\n([\s\S]*?)(?<=\n)---[ \t]*(?:\r?\n|$)/;
const CATEGORIES = { backlog: "backlog", ready: "unstarted", done: "completed" } as const;
/** In the order of the port's numbers, from 1. */
const PRIORITIES: readonly unknown[] = ["urgent", "high", "medium", "low"];

class Fault extends Error {
  readonly error: WorkSourceError;
  constructor(error: WorkSourceError) {
    super(error.kind);
    this.error = error;
  }
}

const notFound = (id: string) => new Fault({ kind: "not_found", resource: "issue", id });
const broken = (file: string, why: string) =>
  // The name is quoted, so that no sign in it can break the sentence.
  new Fault({ kind: "malformed_payload", reason: `${JSON.stringify(file)} is not a ticket: ${why}.` });
const errorCode = (error: unknown) => (error as NodeJS.ErrnoException).code;

/** The bytes and times of a plain file that has no other name, so nothing outside the folder is read. */
async function readPlain(folder: string, file: string) {
  // NONBLOCK: opening a pipe must not wait for a writer.
  const handle = await open(join(folder, file), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch(
    (error: unknown) => {
      if (errorCode(error) === "ELOOP") throw broken(file, "it is a link");
      throw error;
    },
  );
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) throw broken(file, "it is not a file");
    if (stat.nlink > 1) throw broken(file, "it is a link");
    if (stat.size > MAX_BYTES) throw broken(file, "it is larger than 64 KiB");
    return { bytes: await handle.readFile(), stat };
  } finally {
    await handle.close();
  }
}

function readHead(file: string, head: string) {
  // Its warnings and pretty errors hold lines of the ticket, so it must print none.
  const document = parseDocument(head, { prettyErrors: false, logLevel: "error" });
  if (document.errors.length || document.warnings.length) throw broken(file, "its head is not valid YAML");
  let values: unknown;
  try {
    values = document.toJS() ?? {};
  } catch {
    throw broken(file, "its head is not valid YAML");
  }
  if (typeof values !== "object" || Array.isArray(values)) throw broken(file, "its head is not a list of fields");
  const { state = "ready", priority, blocked_by = [], ...rest } = values as Record<string, unknown>;
  // A misspelled blocked_by would otherwise start a ticket too early.
  if (Object.keys(rest).length) throw broken(file, "its head may hold only state, priority and blocked_by");
  if (state !== "backlog" && state !== "ready" && state !== "done")
    throw broken(file, "its state is not backlog, ready or done");
  if (priority !== undefined && !PRIORITIES.includes(priority))
    throw broken(file, "its priority is not urgent, high, medium or low");
  const blockers = [blocked_by].flat();
  if (!blockers.every((number) => Number.isSafeInteger(number) && NUMBER.test(String(number))))
    throw broken(file, "its blocked_by is not a list of ticket numbers");
  if (blockers.length > MAX_BLOCKERS) throw broken(file, `its blocked_by names more than ${MAX_BLOCKERS} tickets`);
  return {
    state: state as keyof typeof CATEGORIES,
    priority: PRIORITIES.indexOf(priority) + 1,
    blockers: [...new Set(blockers as number[])],
  };
}

async function readTicket(folder: string, file: string) {
  const number = file.slice(0, -".md".length);
  if (!NUMBER.test(number)) throw broken(file, "its name is not a ticket number");
  const { bytes, stat } = await readPlain(folder, file);
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw broken(file, "it is not UTF-8 text");
  }
  const head = HEAD.exec(text);
  if (!head && /^---[ \t]*\r?\n/.test(text)) throw broken(file, "its head has no closing ---");
  const tokens = lexer(text.slice(head?.[0].length ?? 0));
  const heading = tokens.find((token): token is Tokens.Heading => token.type === "heading");
  const title = heading?.text.trim();
  if (!title) throw broken(file, "it has no heading for a title");
  return {
    ...readHead(file, head?.[1] ?? ""),
    number: Number(number),
    title,
    description: tokens
      .filter((token) => token !== heading)
      .map((token) => token.raw)
      .join("")
      // Spaces before the first word can be the indentation of a code block.
      .replace(/^(?:[ \t]*\r?\n)+/, "")
      .trimEnd(),
    revision: `sha256:${createHash("sha256").update(bytes).digest("hex")}`,
    // Some file systems keep no time of birth.
    createdAtMs: Math.floor(stat.birthtimeMs || stat.mtimeMs),
    updatedAtMs: Math.floor(stat.mtimeMs),
  };
}

async function attempt<T>(read: () => Promise<T>): Promise<WorkSourceResult<T>> {
  try {
    return { ok: true, value: await read() };
  } catch (error) {
    if (error instanceof Fault) return { ok: false, error: error.error };
    const reason = `the tickets folder can't be read: ${errorCode(error) ?? "io"}`;
    return { ok: false, error: { kind: "unavailable", statusCode: null, reason } };
  }
}

export function ticketsFolderWorkSource({
  folder,
  name,
  report,
}: TicketsFolderOptions): Pick<WorkSource, "health" | "getIssue"> & QueueReader {
  // After a link, `..` leads the system elsewhere than `join` and `resolve`.
  if (!isAbsolute(folder) || folder.split("/").includes(".."))
    throw new Error("ticketsFolderWorkSource: the folder must be an absolute path without ..");
  if (!NAME.test(name)) throw new Error("ticketsFolderWorkSource: the name is not valid");
  const instanceId = `folder:${name}`;
  const prefix = name.toUpperCase();
  const keyOf = (number: number) => `${prefix}-${number}`;

  /** A link in the folder's place would lead every read elsewhere. */
  async function checkFolder() {
    // `resolve` drops a slash at the end, which would make `lstat` follow the link.
    if ((await lstat(resolve(folder))).isDirectory()) return;
    const reason = "the tickets folder can't be read: it is a link or not a folder";
    throw new Fault({ kind: "unavailable", statusCode: null, reason });
  }

  async function byKey(key: string) {
    const number = key.slice(prefix.length + 1);
    if (key !== `${prefix}-${number}` || !NUMBER.test(number)) throw notFound(key);
    await checkFolder();
    return readTicket(folder, `${number}.md`).catch((error: unknown) => {
      throw errorCode(error) === "ENOENT" ? notFound(key) : error;
    });
  }

  // Hidden files are what editors and systems leave behind.
  const ticketFiles = async () =>
    (await readdir(folder)).filter((file) => !file.startsWith(".") && file.endsWith(".md"));

  /** Differs after a file was added, removed, replaced or written. */
  const stamp = async (files: readonly string[]) =>
    JSON.stringify(
      await Promise.all(
        files.toSorted().map(async (file) => {
          // A file that is gone by now has no times.
          const stat = await lstat(join(folder, file)).catch(() => undefined);
          return [file, stat?.ino, stat?.size, stat?.mtimeMs, stat?.ctimeMs];
        }),
      ),
    );

  type Ticket = Awaited<ReturnType<typeof readTicket>>;
  /** A file says only what its ticket waits for, so these are the only relations. */
  const relations = ({ number, blockers }: Ticket): WorkSourceRelation[] =>
    blockers.map((blocker) => ({
      id: `${keyOf(blocker)}:blocks:${keyOf(number)}`,
      direction: "inverse",
      type: "blocks",
      issueId: keyOf(blocker),
      relatedIssueId: keyOf(number),
    }));

  function toIssue(ticket: Ticket): WorkSourceIssue {
    const { number, state, title, description, priority, revision, createdAtMs, updatedAtMs } = ticket;
    const id = keyOf(number);
    return {
      id,
      identifier: id,
      teamId: name,
      title,
      description,
      state: { id: state, teamId: name, name: state, category: CATEGORIES[state] },
      labelIds: [],
      priority,
      archived: false,
      createdAtMs,
      updatedAtMs,
      sourceRevision: revision,
      // A file does not say who wrote it.
      authorship: {
        connectorInstanceId: instanceId,
        sourceObjectId: id,
        objectKind: "issue",
        sourceRevision: revision,
        verdict: "unattributed",
        unattributedReason: "missing_actor",
      },
      comments: [],
      relations: relations(ticket),
    };
  }

  const toFacts = (ticket: Ticket): IssueFacts => ({
    id: keyOf(ticket.number),
    identifier: keyOf(ticket.number),
    teamId: name,
    category: CATEGORIES[ticket.state],
    archived: false,
    sourceRevision: ticket.revision,
    relations: relations(ticket),
  });

  return {
    instanceId,

    async health() {
      const result = await attempt(async () => {
        await checkFolder();
        await readdir(folder);
      });
      if (!result.ok) return { status: "unavailable", reason: result.error.kind };
      return { status: "ok", workspaceId: name, actorId: instanceId, actorKind: "service" };
    },

    listQueue: (observeIds?: readonly string[]) =>
      attempt(async () => {
        const tickets = new Map<number, Ticket>();
        let complete = true;
        await checkFolder();
        const files = await ticketFiles();
        const before = await stamp(files);
        for (const file of files) {
          try {
            const ticket = await readTicket(folder, file);
            tickets.set(ticket.number, ticket);
          } catch (error) {
            complete = false;
            const fault = error instanceof Fault ? error : broken(file, `it can't be read (${errorCode(error)})`);
            report((fault.error as { reason: string }).reason);
          }
        }
        const stable = (await stamp(await ticketFiles())) === before;
        complete &&= stable;
        const dependency = (number: number): QueueDependency => {
          const state = tickets.get(number)?.state;
          return {
            key: keyOf(number),
            sourceId: keyOf(number),
            state: state === undefined ? "unknown" : state === "done" ? "closed" : "open",
          };
        };
        const all = [...tickets.values()];
        const ready = all.filter(({ state }) => state === "ready");
        const backlog = { count: all.filter(({ state }) => state === "backlog").length, complete };
        const wanted = new Set(observeIds);
        const observed = new Map(
          stable && wanted.size
            ? all.filter(({ number }) => wanted.has(keyOf(number))).map(({ number, state }) => [keyOf(number), state])
            : [],
        );
        if (ready.length > MAX_TICKETS) {
          complete = false;
          report(`The tickets folder has more than ${MAX_TICKETS} ready tickets. Give some the state backlog or done.`);
        }
        return {
          tickets: ready.slice(0, MAX_TICKETS).map(({ number, title, priority, revision, createdAtMs, blockers }) => ({
            key: keyOf(number),
            sourceId: keyOf(number),
            sourceRevision: revision,
            title,
            // The port wants a web address and a file has none. `.invalid` never leads anywhere.
            url: `https://folder.invalid/${name}/${number}.md`,
            category: "unstarted" as const,
            priority,
            createdAtMs,
            dependsOn: blockers.map(dependency),
          })),
          complete,
          backlog,
          ...(wanted.size > 0 && {
            observations: [...wanted].map((sourceId) => {
              const state = observed.get(sourceId);
              return {
                sourceId,
                state: state === "done" ? ("done" as const) : state ? ("open" as const) : ("unknown" as const),
              };
            }),
          }),
        };
      }),

    getIssue: (ref) => attempt(async () => toIssue(await byKey(ref.kind === "id" ? ref.id : ref.identifier))),

    getIssueFacts: (ids) =>
      attempt(async () => {
        if (!ids.length || new Set(ids).size !== ids.length)
          throw new Fault({ kind: "invalid_input", field: "ids", reason: "expected distinct ticket IDs" });
        return Promise.all(ids.map(async (id) => toFacts(await byKey(id))));
      }),
  };
}
