import { createHash } from "node:crypto";
import { ApiError, createClient } from "@acharapakha/factory-contracts/sdk";
import { changeText } from "@acharapakha/factory-contracts/words";
import { queueRead } from "./queue-read.ts";

type Client = ReturnType<typeof createClient>;
type Inline = Extract<
  Awaited<ReturnType<Client["getInbox"]>>["entries"][number]["body"]["value"],
  { variant: "inline" }
>;
type ApprovalView = Extract<Inline["data"], { variant: "approval" }>["view"];

type Mark = NonNullable<Awaited<ReturnType<Client["getApprovalMark"]>>["mark"]>;
type Hit = Mark["hits"][number];

/** Whether a rule of the factory found something in the change that always waits for the owner. */
export type Critical =
  | { readonly state: "critical"; readonly hits: readonly Hit[] }
  | { readonly state: "not_critical" }
  | { readonly state: "unknown" };
export interface OpenApproval {
  readonly approvalId: string;
  readonly itemId?: string;
  readonly title: string;
  readonly createdAt: string;
  readonly critical: Critical;
  /** What a decision is about. Another digest is another request, even under the same ID. */
  readonly scopeDigest: string;
  /** Whether the factory takes a decision on it now. */
  readonly decidable: boolean;
}
/** The exact change, or why there is none to show. */
export type Change =
  | {
      readonly state: "shown";
      readonly commit: string;
      readonly digest: string;
      readonly byteCount: number;
      /** Files in the whole change. Git names one twice when its kind changes. */
      readonly fileCount: number;
      readonly lines: readonly string[];
      /** Lines at the end that are not in `lines`. */
      readonly leftOut: number;
      /** Lines with signs that are written out, and files whose content is not shown, in the whole change. */
      readonly writtenOut: number;
      readonly binaryFiles: number;
    }
  | { readonly state: "none" | "unreadable" | "differs" };
/** All that belongs to one digest. Whether it still waits is what the board says. */
export interface ApprovalDetail {
  readonly approvalId: string;
  readonly scopeDigest: string;
  readonly pending: boolean;
  readonly title: string;
  /** Whether this answer says so, too. That of the board can be older or newer. */
  readonly decidable: boolean;
  /** One fact per line. */
  readonly would: readonly string[];
  readonly untrusted: boolean;
  readonly critical: Critical;
  readonly steps: readonly {
    readonly id: string;
    readonly action: string;
    readonly target: string;
    readonly revision?: string;
    readonly commit?: string;
    readonly conditions: string;
  }[];
  readonly evidence: readonly { readonly name: string; readonly digest: string }[];
  readonly change: Change;
}
export interface Board {
  readonly projectId: string;
  /** When the factory was asked. */
  readonly asOf: string;
  readonly items: Awaited<ReturnType<Client["listWork"]>>["items"];
  /** Whether older items follow, which are not here. */
  readonly older: boolean;
  /** Null when the inbox can't be read. */
  readonly approvals: readonly OpenApproval[] | null;
  /** Whether the inbox was read to its end. */
  readonly allApprovals: boolean;
}
/** What the agents of one item used. A unit that is absent is not known. */
export interface ItemUsage {
  readonly quantitiesByUnit: readonly { readonly unit: string; readonly quantity: number }[];
}
export type ReadProblem = "login_refused" | "no_answer";
export class ReadFailed extends Error {
  readonly problem: ReadProblem;
  constructor(problem: ReadProblem) {
    super(problem);
    this.problem = problem;
  }
}

const TITLE_LIMIT = 300;
const WITHIN_MS = 10_000;
const digestOf = (bytes: string | Uint8Array) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
/** What the evidence of an approval names when no rule found anything. */
const EMPTY_MARK = digestOf('{"hits":[]}');
/** More than this makes a browser slow. The terminal shows a longer change whole. */
const LINES_LIMIT = 5_000;
const SIGNS_LIMIT = 1_000_000;

function shownChange(commit: string, digest: string, bytes: Uint8Array): Change {
  const { lines: all, writtenOut, binaryFiles } = changeText(bytes);
  const fileCount = new Set(all.filter((line) => /^!?diff --git /.test(line))).size;
  let signs = 0;
  // Only whole lines: a line that is cut could read as something else.
  const over = all.findIndex((line, index) => {
    signs += line.length;
    return index >= LINES_LIMIT || signs > SIGNS_LIMIT;
  });
  const lines = over < 0 ? all : all.slice(0, over);
  const leftOut = all.length - lines.length;
  return {
    state: "shown",
    commit,
    digest,
    byteCount: bytes.length,
    fileCount,
    lines,
    leftOut,
    writtenOut,
    binaryFiles,
  };
}

const decidable = ({ actions }: ApprovalView) =>
  actions.some(({ operationId }) => operationId === "SubmitApprovalDecision");

function shorten(text: string): string {
  const signs = [...text];
  return signs.length > TITLE_LIMIT ? `${signs.slice(0, TITLE_LIMIT).join("")}…` : text;
}

// Missing details can leave the rest of the answer useful. A refused login invalidates all of it.
function optional(error: unknown) {
  if (error instanceof ReadFailed) throw error;
  return undefined;
}

/** Asks the factory for what the board shows, and for nothing else. Every tab gets the same answer for a short while. */
export function boardReads(
  { baseUrl, token, projectId }: { readonly baseUrl: string; readonly token: string; readonly projectId: string },
  keepMs: number,
) {
  const client = createClient({ baseUrl, token, projectId });
  let active = new AbortController();
  const deadline = () => AbortSignal.any([active.signal, AbortSignal.timeout(WITHIN_MS)]);
  /** The mark of an approval belongs to its exact content, so an answer stays true. */
  let marks = new Map<string, Critical>();
  type Check = (signal: AbortSignal) => Promise<unknown>;
  const checkProject = (signal: AbortSignal) => client.listWork({ limit: 1 }, { signal });
  let retry: Check | undefined;
  let last: { readonly answer: Promise<Board>; readonly at: number; over: boolean } | undefined;

  // All tabs use one factory login. Even a reload must first prove access to the project.
  async function read<T>(
    signal: AbortSignal,
    send: (signal: AbortSignal) => Promise<T>,
    check: Check | "item" = send,
  ): Promise<T> {
    if (retry) {
      try {
        await retry(signal);
        signal.throwIfAborted();
        retry = undefined;
      } catch {
        throw new ReadFailed("login_refused");
      }
    }
    try {
      return await send(signal);
    } catch (error) {
      signal.throwIfAborted();
      if (!(error instanceof ApiError && ["unauthenticated", "access_denied"].includes(error.problem.code)))
        throw error;
      // Missing items and owner-only details give the same refusal as a missing project.
      if (check === "item" && error.problem.code === "access_denied") {
        await read(signal, checkProject);
        throw error;
      }
      tell(error);
      retry = check === "item" ? checkProject : check;
      last = undefined;
      marks.clear();
      const failure = new ReadFailed("login_refused");
      active.abort(failure);
      active = new AbortController();
      throw failure;
    }
  }

  /** Not critical is only what the approval's own evidence says, too. Any answer that doesn't fit is `unknown`. */
  async function criticalOf({ scope, bundle }: ApprovalView, signal: AbortSignal): Promise<Critical> {
    const known = marks.get(`${scope.approvalId} ${scope.scopeDigest}`);
    if (known) return known;
    const { approvalId } = scope;
    const answer = await read(signal, (signal) => client.getApprovalMark(approvalId, { signal }), "item").catch(
      optional,
    );
    const hits = answer?.scopeDigest === scope.scopeDigest ? answer.mark?.hits : undefined;
    if (answer?.state === "critical" && hits?.length) return { state: "critical", hits };
    const named = bundle.items.filter(({ ref }) => ref.kind === "critical_mark");
    return answer?.state === "not_critical" &&
      hits?.length === 0 &&
      named.length === 1 &&
      named[0]?.digest === EMPTY_MARK
      ? { state: "not_critical" }
      : { state: "unknown" };
  }

  /** The items are worth showing even if the inbox doesn't answer. */
  async function approvals(signal: AbortSignal): Promise<Pick<Board, "approvals" | "allApprovals">> {
    const inbox = await read(signal, (signal) => client.getInbox({ state: "open", limit: 100 }, { signal })).catch(
      optional,
    );
    if (!inbox) return { approvals: null, allApprovals: false };
    const seen = new Map<string, Critical>();
    const open: OpenApproval[] = [];
    for (const { thread, createdAt, body } of inbox.entries) {
      const { value } = body;
      if (value.variant !== "inline" || value.data.variant !== "approval") continue;
      const { view } = value.data;
      if (view.state !== "pending") continue;
      const critical = await criticalOf(view, signal);
      if (critical.state !== "unknown") seen.set(`${view.scope.approvalId} ${view.scope.scopeDigest}`, critical);
      open.push({
        approvalId: view.scope.approvalId,
        ...(thread?.itemId !== undefined && { itemId: thread.itemId }),
        title: shorten(view.title),
        createdAt,
        critical,
        scopeDigest: view.scope.scopeDigest,
        decidable: decidable(view),
      });
    }
    if (!signal.aborted) marks = seen;
    return { approvals: open, allApprovals: inbox.next === undefined };
  }

  async function ask(): Promise<Board> {
    const asOf = new Date().toISOString();
    const signal = deadline();
    try {
      // The items come first: an approval that is asked for in between then shows up, and none is hidden.
      const { items, next } = await read(signal, (signal) => client.listWork({}, { signal }));
      return { projectId, asOf, items, older: next !== undefined, ...(await approvals(signal)) };
    } catch (error) {
      return failed(error);
    }
  }

  let told = "";
  /** Says a new reason once in the terminal. The page itself shows only what to do. */
  function tell(error: unknown) {
    const reason = error instanceof ApiError ? error.problem.code : error instanceof Error ? error.message : "unknown";
    if (reason !== told) console.error(`The factory gave no usable answer: ${reason}`);
    told = reason;
  }

  function failed(error: unknown): never {
    if (error instanceof ReadFailed) throw error;
    tell(error);
    throw new ReadFailed("no_answer");
  }

  /** The change is shown only when its bytes are the ones that the approval's evidence names. */
  async function changeOf({ scope, bundle }: ApprovalView, signal: AbortSignal): Promise<Change> {
    const [diff, ...others] = bundle.items.filter(({ variant }) => variant === "diff");
    const [commit, ...further] = new Set(scope.steps.map(({ artifactRevision }) => artifactRevision));
    if (!diff || others.length > 0 || !commit || further.length > 0) return { state: "none" };
    const { approvalId } = scope;
    const { id } = diff.ref;
    const sent = await read(signal, (signal) => client.getEntryEvidence(approvalId, id, { signal }), "item").catch(
      optional,
    );
    if (!sent) return { state: "unreadable" };
    const bytes = Buffer.from(sent.bytes, "base64");
    return digestOf(bytes) === diff.digest && bytes.length === sent.byteCount
      ? shownChange(commit, diff.digest, bytes)
      : { state: "differs" };
  }

  async function approval(id: string): Promise<ApprovalDetail> {
    const signal = deadline();
    try {
      const view = await read(signal, (signal) => client.getApproval(id, { signal }), "item");
      const [critical, change] = await Promise.all([criticalOf(view, signal), changeOf(view, signal)]);
      const { scope, bundle } = view;
      return {
        approvalId: scope.approvalId,
        scopeDigest: scope.scopeDigest,
        pending: view.state === "pending",
        title: view.title,
        decidable: decidable(view),
        would: view.consequences.approve.split("\n"),
        untrusted: view.labels.untrusted || bundle.labels.untrusted,
        critical,
        steps: scope.steps.map(({ stepId, action, targetRef, artifactRevision, conditions }) => ({
          id: stepId,
          action,
          target: `${targetRef.system} ${targetRef.object}`,
          ...(targetRef.revision !== undefined && { revision: targetRef.revision }),
          ...(artifactRevision !== undefined && { commit: artifactRevision }),
          conditions: JSON.stringify(conditions),
        })),
        evidence: bundle.items.map(({ variant, ref, digest }) => ({ name: `${variant}: ${ref.id}`, digest })),
        change,
      };
    } catch (error) {
      return failed(error);
    }
  }

  async function usage(itemId: string): Promise<ItemUsage> {
    try {
      const { quantitiesByUnit } = await read(
        deadline(),
        (signal) => client.getSpend(itemId, "own", { signal }),
        "item",
      );
      return { quantitiesByUnit: quantitiesByUnit.map(({ unit, quantity }) => ({ unit, quantity })) };
    } catch (error) {
      return failed(error);
    }
  }

  const board = (): Promise<Board> => {
    // However long the factory takes, all tabs together ask it one question at a time.
    if (last && (!last.over || (!retry && performance.now() - last.at <= keepMs))) return last.answer;
    const asked = { answer: ask(), at: performance.now(), over: false };
    const end = () => {
      asked.over = true;
    };
    asked.answer.then(end, end);
    last = asked;
    return asked.answer;
  };
  return {
    board,
    approval,
    usage,
    queue: (askNow: boolean) =>
      read(
        active.signal,
        (signal) => queueRead(client, askNow, signal),
        (signal) => queueRead(client, false, signal),
      ).catch(failed),
  };
}
