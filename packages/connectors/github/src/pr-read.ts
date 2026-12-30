import {
  type CodeHost,
  type CodeHostRepo,
  type CodeHostResult,
  GIT_BRANCH_NAME,
  GIT_OBJECT_ID,
} from "@acharapakha/factory-ports/code-host";
import { rejected, renewOnce } from "./access.ts";
import {
  fetchChecksOnHead,
  fetchRepoVisibility,
  is404,
  isPositiveInt,
  type OpenReadSession,
  parsePr,
  type ReadSession,
} from "./facts.ts";
import { fail, invalid, ok, record, unavailable, validRepo } from "./http.ts";
import { splitOperation } from "./operation.ts";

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
