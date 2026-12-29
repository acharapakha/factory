// Run by hand on a known failed head. Never print check names, the extract or upstream errors.
import { checkLogs, readCheckLog } from "../apps/worker/src/bindings/check-log.ts";
import { githubEntry } from "../packages/connectors/github/src/index.ts";
import { openScanner } from "../packages/platform/scan/src/index.ts";

type Host = Pick<ReturnType<typeof githubEntry.open>, "getChecks" | "readCheckEvidence" | "dispose">;

export async function probe(
  args: readonly string[],
  env: NodeJS.ProcessEnv,
  write: (...parts: readonly (string | number)[]) => void = console.log,
  open: typeof openScanner = openScanner,
  connect: (...args: Parameters<typeof githubEntry.open>) => Host = githubEntry.open,
) {
  const [account, repository, headSha, baseSha, ...rest] = args;
  const [owner, name, extra] = repository?.split("/") ?? [];
  const { FACTORY_SCANNER, FACTORY_ACCOUNT_FILE } = env;
  if (
    !account ||
    !owner ||
    !name ||
    extra !== undefined ||
    rest.length > 0 ||
    !headSha ||
    !baseSha ||
    !FACTORY_SCANNER ||
    !FACTORY_ACCOUNT_FILE
  )
    return "Set FACTORY_SCANNER and FACTORY_ACCOUNT_FILE and pass ACCOUNT OWNER/REPO HEAD_SHA BASE_SHA";
  const scanner = await open({ binaryPath: FACTORY_SCANNER });
  if (!scanner.ok) return "Scanner unavailable";
  const repo = { owner, name };
  const host = connect({ hostname: "github.com", account, repo }, checkLogs(scanner.value, FACTORY_ACCOUNT_FILE));
  try {
    const checks = await host.getChecks(repo, headSha);
    if (!checks.ok || checks.value.overall !== "failed") return "No verified failed checks";
    const result = await readCheckLog(host, { repo, headSha, baseSha, checks: checks.value, provenanceId: "probe" });
    if (result.kind === "unavailable") return result.reason;
    write(
      "Scanned failed step",
      result.stepNumber,
      "head attempts",
      result.head.length,
      "base job",
      result.passed?.jobId ?? "none",
    );
  } finally {
    await host.dispose();
  }
}

if (import.meta.main) {
  const failure = await probe(process.argv.slice(2), process.env).catch(() => "Check read failed");
  if (failure) {
    console.error(failure);
    process.exitCode = 1;
  }
}
