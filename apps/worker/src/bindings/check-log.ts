import { lstat } from "node:fs/promises";
import { basename, dirname } from "node:path";
import {
  type CheckLogs,
  type GitHubCliOptions,
  githubCodeHost,
  type ObserveAttempts,
} from "@acharapakha/factory-connectors/github";
import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import { type AcceptedRevision, type Labels, validateId } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { parseAccountEmails } from "@acharapakha/factory-features/session/activities/host";
import { selectedFailure } from "@acharapakha/factory-features/ship/activities";
import type { Scanner } from "@acharapakha/factory-platform/scan";

type GitHub = ReturnType<typeof githubCodeHost>;
export type CheckLogHost = Partial<Pick<GitHub, "readCheckEvidence" | "firstParent" | "includesCommit">>;

export function workerGitHub(
  options: Pick<GitHubCliOptions, "gh" | "transport">,
  scanner: Scanner,
  accountFile: string,
  providers: readonly string[],
) {
  if (options.gh.hostname !== "github.com") return githubCodeHost(options);
  return githubCodeHost({ ...options, checkLogs: checkLogs(scanner, accountFile, providers) });
}

/** Both public pull requests and check logs need the current addresses of every provider. */
export async function accountEmails(accountFile: string, providers: readonly string[]) {
  const info = await lstat(accountFile);
  if (!info.isFile() || info.size > 4096) throw new Error("Invalid account file");
  const file = await fileSecretStore({ root: dirname(accountFile) }).get(basename(accountFile));
  if (!file.ok) throw new Error("Account file unavailable");
  const accounts = parseAccountEmails(Buffer.from(file.value.reveal()).toString("latin1"), providers);
  if (!accounts.ok) throw new Error("Invalid account file");
  return accounts.value;
}

function checkLogs(scanner: Scanner, accountFile: string, providers: readonly string[]): CheckLogs {
  return {
    async protectedValues() {
      return (await accountEmails(accountFile, providers)).map((email) => ({ email }));
    },
    async clean(bytes, signal) {
      const result = await scanner.scan(bytes, signal);
      return result.ok && result.value.length === 0;
    },
  };
}

type EvidenceRequest = Parameters<GitHub["readCheckEvidence"]>[0];

async function observed(host: CheckLogHost, input: EvidenceRequest) {
  const withheld = { kind: "unavailable", reason: "log_withheld" } as const;
  if (!host.readCheckEvidence) return withheld;
  let attempts: Parameters<ObserveAttempts> | undefined;
  const evidence = await host.readCheckEvidence(input, (...results) => {
    attempts = results;
  });
  if (evidence.kind === "unavailable") return evidence;
  if (!attempts) return withheld;
  const [head, base] = attempts;
  return { ...evidence, head, base };
}

/** The merge needs only the selected check and its executions. Leave the log here. */
export async function readMainEvidence(
  host: CheckLogHost,
  repo: EvidenceRequest["repo"],
  checks: EvidenceRequest["checks"],
) {
  if (!host.firstParent || !host.readCheckEvidence) return null;
  const { headSha } = checks;
  const baseSha = await host.firstParent(repo, headSha);
  if (!baseSha) return null;
  const evidence = await observed(host, { repo, headSha, baseSha, checks, preferNewFailure: true });
  if (evidence.kind === "unavailable") return evidence;
  const { kind, head, base } = evidence;
  return { kind, head, base };
}

type Request = EvidenceRequest & {
  readonly provenanceId: string;
  /** Visibility proved before requesting the log. */
  readonly publicVisibility?: boolean;
};

/** Keep the extract and job names inside the activity. Only the finding goes to the writer. */
export async function readCheckLog(host: CheckLogHost, { provenanceId, publicVisibility, ...input }: Request) {
  if (!validateId(provenanceId)) return { kind: "unavailable", reason: "log_withheld" } as const;
  const evidence = await observed(host, input);
  if (evidence.kind === "unavailable") return evidence;
  const sensitive = publicVisibility !== true || evidence.publicVisibility !== true;
  const labels: Labels = {
    untrusted: true,
    sensitive,
    uSources: [provenanceId],
    sSources: sensitive ? [provenanceId] : [],
  };
  const { kind, failed, passed, stepNumber, extract, head, base } = evidence;
  return { kind, failed, passed, stepNumber, extract, labels, head, base };
}

export async function repairFailure(
  {
    host,
    repository,
  }: {
    host: CheckLogHost & Pick<GitHub, "getChecks" | "liveFacts">;
    repository: { place: { repo: EvidenceRequest["repo"] }; connectorInstanceId: string; baseRef: string };
  },
  target: AcceptedRevision["target"],
) {
  const { repo } = repository.place;
  const { revision: headSha } = target;
  if (
    target.system !== repository.connectorInstanceId ||
    target.object !== `${repo.owner}/${repo.name}:refs/heads/${repository.baseRef}`
  )
    return null;
  const current = await host.getChecks(repo, headSha, repository.baseRef);
  if (!current.ok || current.value.headSha !== headSha) return null;
  const checks = current.value;
  if (checks.overall !== "failed") return "evidence_changed" as const;
  const baseSha = await host.firstParent?.(repo, headSha);
  if (!baseSha) return null;
  const facts = await host
    .liveFacts({ repo, branch: repository.baseRef, effectClass: "merge", skipWorkflows: true })
    .catch(() => null);
  const visibility = facts?.ok ? facts.value.repo_visibility : undefined;
  const provenanceId = digest(["check", target]);
  const evidence = await readCheckLog(host, {
    repo,
    checks,
    headSha,
    baseSha,
    preferNewFailure: true,
    provenanceId,
    publicVisibility: visibility?.status === "known" && visibility.visibility === "public",
  });
  if (evidence.kind !== "available") return evidence.reason === "base_failed" ? ("evidence_changed" as const) : null;
  const selected = selectedFailure(checks, evidence);
  const job = evidence.head[0];
  if (!job || !selected || evidence.failed.jobId !== job.jobId || evidence.failed.checkRunId !== job.checkRunId)
    return null;
  if (selected.cause !== "caused_here") return "evidence_changed" as const;
  const finding = { jobId: job.jobId, name: job.name, check: selected.check };
  // The check name comes from the check listing even when its log cannot leave this activity.
  if (evidence.labels.sensitive)
    return { ...finding, labels: { untrusted: true, sensitive: false, uSources: [provenanceId], sSources: [] } };
  return { ...finding, extract: evidence.extract, labels: evidence.labels };
}
