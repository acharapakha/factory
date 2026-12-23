import { createHash } from "node:crypto";
import { ApiError, createClient } from "@acharapakha/factory-contracts/sdk";

type Client = ReturnType<typeof createClient>;
type Inline = Extract<
  Awaited<ReturnType<Client["getInbox"]>>["entries"][number]["body"]["value"],
  { variant: "inline" }
>;
type ApprovalView = Extract<Inline["data"], { variant: "approval" }>["view"];

/** Whether a rule of the factory found something in the change that always waits for the owner. */
export type Critical =
  | { readonly state: "critical"; readonly reasons: readonly string[] }
  | { readonly state: "not_critical" }
  | { readonly state: "unknown" };
export interface OpenApproval {
  readonly approvalId: string;
  readonly itemId?: string;
  readonly title: string;
  readonly createdAt: string;
  readonly critical: Critical;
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
/** What the evidence of an approval names when no rule found anything. */
const EMPTY_MARK = `sha256:${createHash("sha256").update('{"hits":[]}').digest("hex")}`;

function shorten(text: string): string {
  const signs = [...text];
  return signs.length > TITLE_LIMIT ? `${signs.slice(0, TITLE_LIMIT).join("")}…` : text;
}

/** Asks the factory for what the board shows, and for nothing else. Every tab gets the same answer for a short while. */
export function boardReads(
  { baseUrl, token, projectId }: { readonly baseUrl: string; readonly token: string; readonly projectId: string },
  keepMs: number,
) {
  const client = createClient({ baseUrl, token, projectId });
  /** The mark of an approval belongs to its exact content, so an answer stays true. */
  let marks = new Map<string, Critical>();

  /** Not critical is only what the approval's own evidence says, too. Any answer that doesn't fit is `unknown`. */
  async function criticalOf({ scope, bundle }: ApprovalView, signal: AbortSignal): Promise<Critical> {
    const known = marks.get(`${scope.approvalId} ${scope.scopeDigest}`);
    if (known) return known;
    const read = await client.getApprovalMark(scope.approvalId, { signal }).catch(() => undefined);
    const hits = read?.scopeDigest === scope.scopeDigest ? read.mark?.hits : undefined;
    if (read?.state === "critical" && hits?.length)
      return { state: "critical", reasons: [...new Set(hits.map(({ reason }) => reason))] };
    const named = bundle.items.filter(({ ref }) => ref.kind === "critical_mark");
    return read?.state === "not_critical" && hits?.length === 0 && named.length === 1 && named[0]?.digest === EMPTY_MARK
      ? { state: "not_critical" }
      : { state: "unknown" };
  }

  /** The items are worth showing without the inbox, so whatever goes wrong here only leaves the approvals unknown. */
  async function approvals(signal: AbortSignal): Promise<Pick<Board, "approvals" | "allApprovals">> {
    const inbox = await client.getInbox({ state: "open", limit: 100 }, { signal }).catch(() => undefined);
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
      });
    }
    marks = seen;
    return { approvals: open, allApprovals: inbox.next === undefined };
  }

  async function ask(): Promise<Board> {
    const asOf = new Date().toISOString();
    const signal = AbortSignal.timeout(WITHIN_MS);
    try {
      // The items come first: an approval that is asked for in between then shows up, and none is hidden.
      const { items, next } = await client.listWork({}, { signal });
      return { projectId, asOf, items, older: next !== undefined, ...(await approvals(signal)) };
    } catch (error) {
      tell(error);
      const refused = error instanceof ApiError && ["unauthenticated", "access_denied"].includes(error.problem.code);
      throw new ReadFailed(refused ? "login_refused" : "no_answer");
    }
  }

  let told = "";
  /** Says a new reason once in the terminal. The page itself shows only what to do. */
  function tell(error: unknown) {
    const reason = error instanceof ApiError ? error.problem.code : error instanceof Error ? error.message : "unknown";
    if (reason !== told) console.error(`The factory gave no usable answer: ${reason}`);
    told = reason;
  }

  let last: { readonly answer: Promise<Board>; readonly at: number; over: boolean } | undefined;
  return (): Promise<Board> => {
    // However long the factory takes, all tabs together ask it one question at a time.
    if (last && (!last.over || performance.now() - last.at <= keepMs)) return last.answer;
    const asked = { answer: ask(), at: performance.now(), over: false };
    const end = () => {
      asked.over = true;
    };
    asked.answer.then(end, end);
    last = asked;
    return asked.answer;
  };
}
