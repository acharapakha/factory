// A stand-in for the code host: a bare repository on disk, and the pull requests and checks in a file next to it.
// Everything is on disk, so a worker that is killed and started again finds the same remote side. The texts and the
// declared effects are the GitHub connector's own, except the settle time; its way to the network is cut.

import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { githubCodeHost, judgeChecks } from "@acharapakha/factory-connectors/github";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { BrokerHost } from "@acharapakha/factory-features/broker/activities";
import type {
  CheckEntry,
  ChecksOnHeadFact,
  CodeHost,
  CodeHostError,
  CodeHostRepo,
  CodeHostResult,
  LivePrState,
  MergeReceipt,
  ProbeEvidence,
  ProbeFieldMismatch,
} from "@acharapakha/factory-ports/code-host";

type Pull = LivePrState & { readonly operationId: string; readonly merge?: MergeReceipt };
interface Remote {
  pulls: Pull[];
  /** How many more readings of a pushed commit say "pending", by commit. */
  pending: Record<string, number>;
  /** Every change that reached this side, in order. */
  writes: string[];
}

export interface DiskCodeHostOptions {
  /** A folder of the test. The repository is `repository.git` in it. */
  readonly folder: string;
  readonly repo: Required<CodeHostRepo>;
  /** How often the checks of a new commit are read as "pending" before they are green. */
  readonly pendingReads: number;
}

/** The methods the factory uses on its way from an approval to a merge. */
export type DiskCodeHost = BrokerHost &
  Pick<CodeHost, "getChecks"> & {
    readonly repository: string;
    writes(): readonly string[];
  };

const CHECK = "test";
/**
 * A write lands here at once or never, so the connector's own minutes would only be waited out. A killed worker's step
 * is looked for half a minute after its last sign of life. The rest is reserve, so that this first look finds an absence that proves
 * nothing yet, also when the next worker starts slowly.
 */
export const SETTLE_TIME_MS = 60_000;
const environment = {
  PATH: process.env.PATH,
  HOME: "/nonexistent",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_AUTHOR_NAME: "Code host",
  GIT_AUTHOR_EMAIL: "host@example.test",
  GIT_COMMITTER_NAME: "Code host",
  GIT_COMMITTER_EMAIL: "host@example.test",
};

/** Git's answer, or undefined when it refuses. */
function git(repository: string, ...args: string[]): Promise<string | undefined> {
  return new Promise((done) => {
    execFile("git", ["-C", repository, ...args], { env: environment, encoding: "utf8" }, (error, out) =>
      done(error ? undefined : out.trim()),
    );
  });
}

const fail = (error: CodeHostError): CodeHostResult<never> => ({ ok: false, error });
const unmet = (expected: string, actual: string) => fail({ kind: "precondition_failed", expected, actual });

export function diskCodeHost({ folder, repo, pendingReads }: DiskCodeHostOptions): DiskCodeHost {
  const repository = join(folder, "repository.git");
  const file = join(folder, "remote.json");
  const cut = async (): Promise<never> => {
    throw new Error("the stand-in has no network");
  };
  const github = githubCodeHost({
    gh: { hostname: "github.com", account: "nobody", allowedRepos: [repo], exec: cut },
    transport: cut,
  });

  const read = (): Remote =>
    existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { pulls: [], pending: {}, writes: [] };
  const change = <T>(work: (remote: Remote) => T): T => {
    const remote = read();
    const result = work(remote);
    writeFileSync(`${file}.new`, JSON.stringify(remote));
    renameSync(`${file}.new`, file);
    return result;
  };

  const known = ({ owner, name }: CodeHostRepo) => owner === repo.owner && name === repo.name;
  const notHere = fail({ kind: "not_found", resource: "repo", ref: `${repo.owner}/${repo.name}` });
  const tip = (branch: string) => git(repository, "rev-parse", "--verify", "--quiet", `refs/heads/${branch}`);
  const target = (n: number) => `${repo.owner}/${repo.name}#${n}`;
  const represent = (pr: { head: string; base: string; title: string; body: string }) =>
    digest({ head: pr.head, base: pr.base, title: pr.title, body: pr.body });

  /** Each reading of a pushed commit brings its checks one step closer to green. */
  const checksOf = (sha: string, requiredChecks: readonly string[] = []): ChecksOnHeadFact => {
    const left = change((remote) => {
      const now = remote.pending[sha];
      if (now) remote.pending[sha] = now - 1;
      return now;
    });
    if (left === undefined) return { status: "unknown", reason: "unverified_404" };
    const runs = left > 0;
    const entries: CheckEntry[] = [
      {
        name: CHECK,
        kind: "check_run",
        ...(runs ? { status: "in_progress", conclusion: null } : { status: "completed", conclusion: "success" }),
      },
    ];
    const required = requiredChecks.map((name) => ({ name, mustSucceed: true }));
    return {
      status: "known",
      checks: { headSha: sha, entries, ...judgeChecks({ entries, suites: [], required, settled: true }) },
    };
  };

  /** The pull request with the branch as it is now, not as it was when it was opened. */
  const livePull = async (n: number | undefined): Promise<Pull | undefined> => {
    const pull = read().pulls.find((candidate) => candidate.prNumber === n);
    if (pull === undefined || pull.merged) return pull;
    const [headSha = pull.headSha, baseSha = pull.baseSha] = await Promise.all([tip(pull.headRef), tip(pull.baseRef)]);
    return { ...pull, headSha, baseSha };
  };

  const differences = (
    pull: Pull,
    wanted: { expectedHeadSha: string; base: string; expectedDigest: string },
  ): ProbeFieldMismatch[] =>
    (
      [
        ["headSha", wanted.expectedHeadSha, pull.headSha],
        ["baseRef", wanted.base, pull.baseRef],
        ["representationDigest", wanted.expectedDigest, pull.representationDigest],
      ] as const
    ).flatMap(([field, expected, actual]) => (expected === actual ? [] : [{ field, expected, actual }]));

  const evidenceOf = (probe: ProbeEvidence["probe"], pull?: Pull): ProbeEvidence => ({
    probe,
    observedAtMs: Date.now(),
    ...(pull && {
      prNumber: pull.prNumber,
      headSha: pull.headSha,
      baseRef: pull.baseRef,
      merged: pull.merged,
      representationDigest: pull.representationDigest,
    }),
  });
  /** Every read here is complete, so an absence is a proof once the settle time is over. */
  const absent = (probe: ProbeEvidence["probe"]) =>
    ({
      ok: true,
      result: { variant: "absent", authoritative: true, observedAt: Date.now(), evidence: evidenceOf(probe) },
    }) as const;
  const conflicting = (targetId: string, evidence: ProbeEvidence, mismatches: readonly ProbeFieldMismatch[]) =>
    ({
      ok: true,
      result: {
        variant: "present_conflicting",
        targetId,
        evidence,
        difference: { summary: mismatches.map(({ field }) => field).join(", "), mismatches },
      },
    }) as const;

  return {
    repository,
    writes: () => read().writes,
    manifest: () =>
      github.manifest().map((effect) => ({
        ...effect,
        absenceAuthoritativeAfter: effect.absenceAuthoritativeAfter === "never" ? "never" : `${SETTLE_TIME_MS}ms`,
      })),
    render: github.render,
    mergeRule: async () => ({ ok: true, value: { requiresMergeQueue: false } }),
    readQueue: cut,
    enqueuePr: cut,
    dequeuePr: cut,

    async getChecks(asked, sha, branch) {
      if (!known(asked) || branch !== repo.defaultBranch) return notHere;
      const fact = checksOf(sha);
      return fact.status === "known" ? { ok: true, value: fact.checks } : notHere;
    },
    async liveFacts({ repo: asked, branch, baseBranch = repo.defaultBranch, headSha, prNumber, ...more }) {
      const { pushedCommitTree, requiredChecks } = more;
      if (!known(asked)) return notHere;
      const [sha, baseSha, pull] = await Promise.all([tip(branch), tip(baseBranch), livePull(prNumber)]);
      // A commit that isn't here yet is looked up in the caller's checked copy, as the real connector does.
      const pushed = headSha !== undefined && (await git(repository, "cat-file", "-t", headSha)) === "commit";
      const place = pushed ? repository : pushedCommitTree?.mirrorPath;
      const ancestry =
        headSha === undefined || baseSha === undefined || place === undefined
          ? undefined
          : (await git(place, "cat-file", "-t", baseSha)) === "commit"
            ? (await git(place, "merge-base", "--is-ancestor", baseSha, headSha)) !== undefined
            : undefined;
      return {
        ok: true,
        value: {
          checkedAtMs: Date.now(),
          repo_visibility: {
            status: "known",
            visibility: "private",
            ownerType: "User",
            defaultBranch: repo.defaultBranch,
          },
          // As GitHub answers for a person's repository and a login that doesn't administer it.
          audience: { status: "unknown", reason: "app_installations_unenumerable" },
          integrations: { status: "unknown", reason: "missing_permission" },
          triggers_executor: pushed
            ? { status: "known", triggeredJobs: [] }
            : { status: "unknown", reason: "pushed_workflows_unverified" },
          ref_state:
            sha === undefined ? { status: "known", state: "absent" } : { status: "known", state: "present", sha },
          base_ref:
            baseSha === undefined
              ? { status: "known", state: "absent" }
              : { status: "known", state: "present", sha: baseSha },
          branch_protection: { status: "unknown", reason: "missing_permission" },
          checks_on_head: headSha === undefined ? { status: "not_applicable" } : checksOf(headSha, requiredChecks),
          pr_state: pull === undefined ? { status: "not_applicable" } : { status: "known", pr: pull },
          headIncludesBase:
            headSha === undefined || baseSha === undefined || ancestry === undefined
              ? { status: "unknown", reason: "ancestry_unverified" }
              : { status: "known", headSha, baseBranch, baseSha, includesBase: ancestry },
        },
      };
    },

    async pushBranch({ repo: asked, branch, headSha, expectedOldSha, mirrorPath }) {
      if (!known(asked)) return notHere;
      const lease = `--force-with-lease=refs/heads/${branch}:${expectedOldSha ?? ""}`;
      const sent = await git(mirrorPath, "push", "--quiet", lease, repository, `${headSha}:refs/heads/${branch}`);
      if (sent === undefined) return fail({ kind: "conflict", resource: "ref", reason: "the push was refused" });
      change((remote) => {
        remote.pending[headSha] ??= pendingReads;
        remote.writes.push(`push ${branch} ${headSha}`);
      });
      return { ok: true, value: { branch, headSha, previousSha: expectedOldSha } };
    },

    async probeRef({ branch, expectedSha }) {
      const sha = await tip(branch);
      if (sha === undefined) return absent("ref_equals_sha");
      const targetId = `refs/heads/${branch}`;
      const evidence = { probe: "ref_equals_sha", observedAtMs: Date.now(), branch, headSha: sha } as const;
      if (sha === expectedSha) return { ok: true, result: { variant: "present_matching", targetId, evidence } };
      return conflicting(targetId, evidence, [{ field: "headSha", expected: expectedSha, actual: sha }]);
    },

    async openPr({ repo: asked, operationId, head, expectedHeadSha, base, title, body, expectedRepresentationDigest }) {
      if (!known(asked)) return notHere;
      const [headSha, baseSha] = await Promise.all([tip(head), tip(base)]);
      if (headSha !== expectedHeadSha || baseSha === undefined) return unmet(expectedHeadSha, headSha ?? "absent");
      const representationDigest = represent({ head, base, title, body });
      if (representationDigest !== expectedRepresentationDigest)
        return unmet(expectedRepresentationDigest, representationDigest);
      return change((remote) => {
        if (remote.pulls.some((pull) => pull.headRef === head && pull.state === "open"))
          return fail({ kind: "conflict", resource: "pr", reason: "the branch has an open pull request" });
        const prNumber = remote.pulls.length + 1;
        const texts = { title, body, representationDigest };
        const refs = { headRef: head, headSha, baseRef: base, baseSha };
        remote.pulls.push({ prNumber, operationId, state: "open", merged: false, draft: false, ...refs, ...texts });
        remote.writes.push(`open ${target(prNumber)}`);
        const url = `https://code-host.test/${repo.owner}/${repo.name}/pull/${prNumber}`;
        return {
          ok: true,
          value: { prNumber, url, state: "open", head, headSha, base, baseSha, representationDigest },
        };
      });
    },

    async updatePr({ repo: asked, prNumber, head, base, title, body, ...expected }) {
      if (!known(asked)) return notHere;
      const { expectedHeadSha, expectedPreviousRepresentationDigest, expectedRepresentationDigest } = expected;
      const pull = await livePull(prNumber);
      if (pull === undefined || pull.merged || pull.headRef !== head)
        return fail({ kind: "conflict", resource: "pr", reason: "the branch has no such open pull request" });
      const [wrong] = differences(pull, {
        expectedHeadSha,
        base,
        expectedDigest: expectedPreviousRepresentationDigest,
      });
      if (wrong) return unmet(wrong.expected, wrong.actual);
      const representationDigest = represent({ head, base, title, body });
      if (representationDigest !== expectedRepresentationDigest)
        return unmet(expectedRepresentationDigest, representationDigest);
      const { headSha, baseSha } = pull;
      return change((remote) => {
        remote.pulls = remote.pulls.map((old) =>
          old.prNumber === prNumber ? { ...old, title, body, representationDigest } : old,
        );
        remote.writes.push(`update ${target(prNumber)}`);
        const url = `https://code-host.test/${repo.owner}/${repo.name}/pull/${prNumber}`;
        return {
          ok: true,
          value: { prNumber, url, state: "open", head, headSha, base, baseSha, representationDigest },
        };
      });
    },

    async closePr({ prNumber, expectedHeadSha }) {
      const pull = await livePull(prNumber);
      if (pull?.state !== "open" || pull.merged) return unmet("open", "closed");
      if (pull.headSha !== expectedHeadSha) return unmet(expectedHeadSha, pull.headSha);
      return change((remote) => {
        remote.pulls = remote.pulls.map((old) => (old.prNumber === prNumber ? { ...old, state: "closed" } : old));
        return { ok: true, value: undefined };
      });
    },

    async probePr({ operationId, prNumber, head, base, expectedHeadSha, expectedRepresentationDigest }) {
      const probe = operationId === undefined ? "pr_matches_digest" : "pr_exists_matching";
      const found = read().pulls.find((pull) =>
        operationId === undefined ? pull.prNumber === prNumber : pull.operationId === operationId,
      );
      const pull = await livePull(found?.prNumber);
      if (pull === undefined || pull.headRef !== head) return absent(probe);
      const wrong = differences(pull, { expectedHeadSha, base, expectedDigest: expectedRepresentationDigest });
      const evidence = { ...evidenceOf(probe, pull), probe } as const;
      const targetId = target(pull.prNumber);
      if (wrong.length > 0) return conflicting(targetId, evidence, wrong);
      return { ok: true, result: { variant: "present_matching", targetId, evidence } };
    },

    async mergePr(request) {
      if (!known(request.repo)) return notHere;
      const { expectedHeadSha, expectedBaseRef: base, expectedBaseSha, mergeMethod } = request;
      const pull = await livePull(request.prNumber);
      if (pull === undefined || pull.merged)
        return fail({ kind: "conflict", resource: "merge", reason: "there is no open pull request" });
      const [wrong] = differences(pull, {
        expectedHeadSha,
        base,
        expectedDigest: request.expectedPrRepresentationDigest,
      });
      if (wrong) return unmet(wrong.expected, wrong.actual);
      if (pull.baseSha !== expectedBaseSha) return unmet(expectedBaseSha, pull.baseSha);
      const checks = checksOf(expectedHeadSha, request.requiredChecksOnHead);
      if (checks.status !== "known" || checks.checks.overall !== "green")
        return fail({
          kind: "precondition_failed",
          reason: "ci_not_green_on_head",
          expected: "green",
          actual: "not green",
        });

      const tree = await git(repository, "merge-tree", "--write-tree", expectedBaseSha, expectedHeadSha);
      if (tree === undefined || mergeMethod === "rebase")
        return fail({ kind: "conflict", resource: "merge", reason: "the branches can't be merged" });
      const parents = ["-p", expectedBaseSha, ...(mergeMethod === "merge" ? ["-p", expectedHeadSha] : [])];
      const mergeCommitSha = await git(repository, "commit-tree", tree, ...parents, "-m", pull.title);
      const moved =
        mergeCommitSha !== undefined &&
        (await git(repository, "update-ref", `refs/heads/${base}`, mergeCommitSha, expectedBaseSha)) !== undefined;
      if (!moved) return fail({ kind: "conflict", resource: "merge", reason: "the base moved" });
      const value: MergeReceipt = {
        prNumber: pull.prNumber,
        merged: true,
        mergeCommitSha,
        firstParentSha: expectedBaseSha,
        headSha: expectedHeadSha,
        baseRef: base,
        representationDigest: pull.representationDigest,
      };
      change((remote) => {
        remote.pulls = remote.pulls.map((old) =>
          old.prNumber === pull.prNumber ? { ...pull, state: "closed", merged: true, merge: value } : old,
        );
        remote.pending[mergeCommitSha] = 0;
        remote.writes.push(`merge ${target(pull.prNumber)} ${mergeCommitSha}`);
      });
      return { ok: true, value };
    },

    async probeMerge({ prNumber, expectedHeadSha, expectedBaseRef, expectedBaseSha, expectedPrRepresentationDigest }) {
      const probe = "pr_merged_at_sha";
      const pull = await livePull(prNumber);
      if (pull?.merge === undefined) return absent(probe);
      const { mergeCommitSha, firstParentSha } = pull.merge;
      const wrong = differences(pull, {
        expectedHeadSha,
        base: expectedBaseRef,
        expectedDigest: expectedPrRepresentationDigest,
      });
      if (expectedBaseSha !== undefined && expectedBaseSha !== firstParentSha)
        wrong.push({ field: "firstParentSha", expected: expectedBaseSha, actual: firstParentSha });
      const evidence = { ...evidenceOf(probe, pull), probe, merged: true, mergeCommitSha, firstParentSha } as const;
      if (wrong.length > 0) return conflicting(target(prNumber), evidence, wrong);
      return { ok: true, result: { variant: "present_matching", targetId: target(prNumber), evidence } };
    },
  };
}

/** Where the first commit was made. Other people's later ones come from there, too. */
function seedOf(folder: string) {
  const work = join(folder, "seed");
  const must = async (...args: string[]) => {
    const answer = await git(work, ...args);
    if (answer === undefined) throw new Error(`git ${args[0]} failed`);
    return answer;
  };
  return { work, must };
}

/** Somebody else's work lands on the default branch. Gives its commit. */
export async function moveBranch(
  { folder, repo }: Pick<DiskCodeHostOptions, "folder" | "repo">,
  files: Readonly<Record<string, string>>,
): Promise<string> {
  const { work, must } = seedOf(folder);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(work, name), text);
  await must("add", "--all");
  await must("commit", "--quiet", "--message", "Somebody else's work");
  await must("push", "--quiet", join(folder, "repository.git"), `HEAD:refs/heads/${repo.defaultBranch}`);
  return must("rev-parse", "HEAD");
}

/** Makes the bare repository with one commit on its default branch and gives that commit. */
export async function seedRepository(
  { folder, repo }: Pick<DiskCodeHostOptions, "folder" | "repo">,
  files: Readonly<Record<string, string>>,
  objectFormat: "sha1" | "sha256",
): Promise<string> {
  const { work, must } = seedOf(folder);
  mkdirSync(work, { recursive: true });
  await must("init", "--quiet", `--object-format=${objectFormat}`, `--initial-branch=${repo.defaultBranch}`);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(work, name), text);
  await must("add", "--all");
  await must("commit", "--quiet", "--message", "Start");
  await must("clone", "--quiet", "--bare", ".", join(folder, "repository.git"));
  return must("rev-parse", "HEAD");
}
