import { lstat } from "node:fs/promises";
import { basename, dirname } from "node:path";
import {
  type CheckLogs,
  type GitHubCliOptions,
  githubCodeHost,
  type ObserveAttempts,
} from "@acharapakha/factory-connectors/github";
import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import { type Labels, validateId } from "@acharapakha/factory-contracts";
import { parseAccountEmails } from "@acharapakha/factory-features/session/activities/host";
import type { Scanner } from "@acharapakha/factory-platform/scan";

type GitHub = ReturnType<typeof githubCodeHost>;
export type CheckLogHost = Partial<Pick<GitHub, "readCheckEvidence">>;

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

type Request = Parameters<GitHub["readCheckEvidence"]>[0] & {
  readonly provenanceId: string;
  /** Visibility proved at the merge refusal. */
  readonly publicVisibility?: boolean;
};

/** Keep the extract and job names inside the activity. Only the finding goes to the writer. */
export async function readCheckLog(host: CheckLogHost, { provenanceId, publicVisibility, ...input }: Request) {
  const withheld = { kind: "unavailable", reason: "log_withheld" } as const;
  if (!host.readCheckEvidence || !validateId(provenanceId)) return withheld;
  let attempts: Parameters<ObserveAttempts> | undefined;
  const evidence = await host.readCheckEvidence(input, (...observed) => {
    attempts = observed;
  });
  if (evidence.kind === "unavailable") return evidence;
  if (!attempts) return withheld;
  const [head, base] = attempts;
  const sensitive = publicVisibility !== true || evidence.publicVisibility !== true;
  const labels: Labels = {
    untrusted: true,
    sensitive,
    uSources: [provenanceId],
    sSources: sensitive ? [provenanceId] : [],
  };
  const { kind, failed, passed, stepNumber, extract } = evidence;
  return { kind, failed, passed, stepNumber, extract, labels, head, base };
}
