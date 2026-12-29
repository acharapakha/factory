import {
  type CodeHost,
  type CodeHostRepo,
  type CodeHostResult,
  GIT_BRANCH_NAME,
  GIT_OBJECT_ID,
  type PrComment,
  type PrReview,
  type RevisionAuthorship,
} from "@acharapakha/factory-ports/code-host";
import { rejected, renewOnce } from "./access.ts";
import {
  entity,
  fetchChecksOnHead,
  fetchRepoVisibility,
  is404,
  isPositiveInt,
  matchesUrl,
  type OpenReadSession,
  parsePr,
  type ReadSession,
} from "./facts.ts";
import { fail, invalid, ok, record, unavailable, validRepo } from "./http.ts";
import { splitOperation } from "./operation.ts";
import { author, reviewState } from "./webhook.ts";

export const branch = (value: unknown): value is string => typeof value === "string" && GIT_BRANCH_NAME.test(value);
export const sha = (value: unknown): value is string =>
  typeof value === "string" && GIT_OBJECT_ID.test(value) && !/^0+$/.test(value);
export const validTarget = (repo: CodeHostRepo) =>
  validRepo(repo?.owner, repo?.name) && (repo.defaultBranch === undefined || branch(repo.defaultBranch));
export const malformed = () => unavailable("Invalid GitHub response", 200);

export function readWith(open: OpenReadSession) {
  return async function read<T>(
    repo: CodeHostRepo,
    run: (session: ReadSession, repo: CodeHostRepo) => Promise<CodeHostResult<T>>,
  ): Promise<CodeHostResult<T>> {
    const target = { ...repo };
    if (!validTarget(target)) return invalid("repo");
    return renewOnce(async () => {
      const session = await open(target);
      if (!session.ok) return session;
      const result = await run(session.value, target);
      return session.value.invalidated() ? rejected[session.value.binding] : result;
    });
  };
}

export function decodePr(s: ReadSession, repo: CodeHostRepo, n: number, raw: unknown) {
  if (!record(raw) || !isPositiveInt(n)) return malformed();
  const state = parsePr(s, repo, n, raw);
  if (
    state.status !== "known" ||
    !sha(state.pr.headSha) ||
    !sha(state.pr.baseSha) ||
    state.pr.headSha.length !== state.pr.baseSha.length ||
    (state.pr.merged && state.pr.state !== "closed") ||
    (raw.merged_at !== undefined && (state.pr.merged ? !timestamp(raw.merged_at) : raw.merged_at !== null))
  )
    return malformed();
  const marker = typeof raw.body === "string" ? splitOperation(raw.body).marker : "";
  return ok({ pr: state.pr, marker, raw });
}

async function canReadPulls(s: ReadSession) {
  if (s.binding === "installation") return s.canQuery("pull_requests");
  // A role alone cannot disambiguate a 404 masked by a narrower token.
  const list = await s.get(`${s.repoUrl}/pulls?per_page=1`);
  return list.ok && Array.isArray(list.value.body);
}

export async function readPr(s: ReadSession, repo: CodeHostRepo, n: number) {
  const result = await s.get(`${s.repoUrl}/pulls/${n}`);
  if (!result.ok) {
    if (
      is404(result.error) &&
      (await canReadPulls(s)) &&
      (await fetchRepoVisibility(s, repo.owner, repo.name)).status === "known"
    )
      return fail({ kind: "not_found", resource: "pr", ref: String(n) });
    return result;
  }
  return decodePr(s, repo, n, result.value.body);
}

const prAddress = (hostname: string, { owner, name }: CodeHostRepo, n: number) =>
  `https://${hostname}/${owner}/${name}/pull/${n}`;

/** The address of a pull request that an instance of this connector opened, or undefined for another connector's. */
export function pullRequestUrl(connectorInstanceId: string, repo: CodeHostRepo, n: number): string | undefined {
  const login = /^github:(?:gh:([a-z0-9.-]+):[^:]+|installation:[^:]+)$/.exec(connectorInstanceId);
  return login && validRepo(repo.owner, repo.name) ? prAddress(login[1] ?? "github.com", repo, n) : undefined;
}

export function prUrl(hostname: string, repo: CodeHostRepo, n: number, raw: Record<string, unknown>) {
  const url = prAddress(hostname, repo, n);
  return typeof raw.html_url === "string" && raw.html_url.toLowerCase() === url.toLowerCase()
    ? raw.html_url
    : undefined;
}

export function timestamp(t: unknown): t is string {
  return (
    typeof t === "string" &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(t) &&
    Number.isFinite(Date.parse(t)) &&
    new Date(t).toISOString() === t.replace("Z", ".000Z")
  );
}

export function checkReader(open: OpenReadSession): CodeHost["getChecks"] {
  const read = readWith(open);
  return async function getChecks(repo, headSha, requiredChecks = [], baseBranch) {
    if (!sha(headSha)) return invalid("headSha");
    if (baseBranch !== undefined && !branch(baseBranch)) return invalid("baseBranch");
    if (
      !Array.isArray(requiredChecks) ||
      !Array.from(requiredChecks).every((name) => typeof name === "string" && name.trim())
    )
      return invalid("requiredChecks");
    const required = [...requiredChecks];
    const checkBranch = baseBranch === undefined ? undefined : { branch: baseBranch, rulesSeen: false };
    return read(repo, async (s, target) => {
      // Paginated rules can use the repository's numeric ID.
      if (checkBranch && (await fetchRepoVisibility(s, target.owner, target.name)).status !== "known")
        return unavailable("Cannot verify repository");
      const result = await fetchChecksOnHead(s, {
        repo: target,
        effectClass: "merge",
        headSha,
        requiredChecks: required,
        ...(checkBranch && { checkBranch }),
      });
      return result.status === "known" ? ok(result.checks) : unavailable("Cannot verify checks");
    });
  };
}

export function provenance(
  open: OpenReadSession,
  connectorInstanceId: string,
): Pick<CodeHost, "getPr" | "listPrComments" | "listPrReviews"> {
  const read = readWith(open);
  async function paged<T>(repo: CodeHostRepo, run: (s: ReadSession, repo: CodeHostRepo) => Promise<CodeHostResult<T>>) {
    return read(repo, async (s, target) => {
      const visibility = await fetchRepoVisibility(s, target.owner, target.name);
      return visibility.status === "known" ? run(s, target) : unavailable("Cannot verify repository");
    });
  }
  function identity(raw: Record<string, unknown>, kind: string) {
    const authorId = author(raw.user);
    if (authorId === undefined || !isPositiveInt(raw.id)) return;
    const authorship: RevisionAuthorship = {
      status: "unknown",
      connectorInstanceId,
      sourceObjectId: `github:${kind}:${raw.id}`,
      reportedAuthorAccountId: authorId,
      reason: "per_revision_authorship_unproven",
    };
    return { authorId, authorship };
  }
  async function list<T>(
    s: ReadSession,
    path: string,
    decode: (row: Record<string, unknown>) => T | undefined,
  ): Promise<CodeHostResult<T[]>> {
    const pages = await s.getPages(`${s.repoUrl}${path}?per_page=100`);
    if (!pages.ok) return pages;
    const values: T[] = [];
    const ids = new Set<number>();
    for (const rows of pages.value) {
      if (!Array.isArray(rows)) return malformed();
      for (const row of rows) {
        if (!record(row) || !isPositiveInt(row.id) || ids.has(row.id)) return malformed();
        ids.add(row.id);
        const item = decode(row);
        if (!item) return malformed();
        values.push(item);
      }
    }
    return ok(values);
  }
  return {
    async getPr(target, n) {
      if (!isPositiveInt(n)) return invalid("prNumber");
      return read(target, async (s, repo) => {
        const result = await readPr(s, repo, n);
        if (!result.ok) return result;
        const { pr, raw } = result.value;
        const by = identity(raw, "pr"),
          url = prUrl(s.hostname, repo, n, raw);
        if (
          !by ||
          !url ||
          !timestamp(raw.created_at) ||
          !timestamp(raw.updated_at) ||
          !(raw.merged_at === null || timestamp(raw.merged_at))
        )
          return malformed();
        const { representationDigest: _, ...details } = pr;
        return ok({
          ...details,
          url,
          ...by,
          createdAtIso: raw.created_at,
          updatedAtIso: raw.updated_at,
          mergedAtIso: raw.merged_at,
        });
      });
    },
    async listPrReviews(repo, prNumber) {
      if (!isPositiveInt(prNumber)) return invalid("prNumber");
      return paged(repo, (s) =>
        list<PrReview>(s, `/pulls/${prNumber}/reviews`, (row) => {
          const by = identity(row, "review"),
            state = reviewState(row.state);
          const { body, commit_id, submitted_at } = row;
          if (
            !by ||
            !state ||
            !(body === null || typeof body === "string") ||
            !(commit_id === null || sha(commit_id)) ||
            !(timestamp(submitted_at) || (state === "PENDING" && submitted_at === null)) ||
            (row.pull_request_url !== undefined && !matchesUrl(row.pull_request_url, s.repoUrl, `/pulls/${prNumber}`))
          )
            return;
          return {
            ...by,
            prNumber,
            reviewId: String(row.id),
            state,
            body: body ?? "",
            commitSha: commit_id,
            submittedAt: submitted_at,
          };
        }),
      );
    },
    async listPrComments(repo, prNumber) {
      if (!isPositiveInt(prNumber)) return invalid("prNumber");
      return paged(repo, async (s) => {
        const result: PrComment[] = [];
        for (const [path, kind, field] of [
          ["issues", "issue_comment", "issue_url"],
          ["pulls", "review_comment", "pull_request_url"],
        ] as const) {
          const parent = `/${path}/${prNumber}`;
          const comments = await list<PrComment>(s, `${parent}/comments`, (row) => {
            const by = identity(row, kind);
            if (
              !by ||
              typeof row.body !== "string" ||
              !timestamp(row.created_at) ||
              !timestamp(row.updated_at) ||
              (row[field] !== undefined && !matchesUrl(row[field], s.repoUrl, parent)) ||
              !entity(row, s.repoUrl, `/${path}/comments/${row.id}`)
            )
              return;
            return {
              ...by,
              prNumber,
              kind,
              commentId: String(row.id),
              body: row.body,
              createdAtIso: row.created_at,
              updatedAtIso: row.updated_at,
            };
          });
          if (!comments.ok) return comments;
          result.push(...comments.value);
        }
        return ok(result);
      });
    },
  };
}
