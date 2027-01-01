// How workspace checks ended on the commit of an approval, as its change summary stored it.
// For a joined change these are the results on the agent's commit before the join.
import type { ChangeSummary } from "@acharapakha/factory-contracts";
import { databaseProofNotice } from "@acharapakha/factory-contracts/words";

export function checkLines(
  checks: ChangeSummary["checks"],
  quoted: (text: string) => string,
  beforeJoin = false,
  withOutput = false,
): string[] {
  if (!checks?.length) return ["The factory ran no sandbox checks on this commit."];
  const reasons = { time_limit: "time limit", output_limit: "output limit", sandbox_failed: "sandbox failed" } as const;
  const lines = checks.flatMap(({ command, end, oldCode, output, fromSettings }) => {
    const shown = quoted(command);
    let line: string;
    if (end.variant === "not_finished") line = `  NOT FINISHED (${reasons[end.reason]}): ${shown}`;
    else if (end.exitCode === 0) line = `  passed: ${shown}`;
    else line = `  FAILED with exit code ${end.exitCode}: ${shown}`;
    if (oldCode)
      line = line.concat(
        oldCode.variant === "not_finished"
          ? ". On the old code it did not finish."
          : oldCode.exitCode === 0
            ? ". ON THE OLD CODE IT PASSED TOO, so its tests may not prove the change."
            : ". On the old code it failed, as it should.",
      );
    const details = output?.split("\n") ?? [];
    const scopeNotice = command === "pnpm run check:changed" && !fromSettings && details.includes(databaseProofNotice);
    if (scopeNotice) line += ` — ${databaseProofNotice}`;
    if (!withOutput || end.variant !== "exited" || end.exitCode === 0) return [line];
    if (output === undefined) return [line, "    Its output is not shown."];
    return [
      line,
      ...(output
        ? details.filter((each) => !scopeNotice || each !== databaseProofNotice).map((each) => `    ${quoted(each)}`)
        : []),
    ];
  });
  const machine = checks.some(({ place }) => place === "machine");
  const onMac = beforeJoin
    ? "The factory ran checks before the join, on the agent's commit on the Mac, and not again on this one:"
    : "The factory ran checks on this commit on the Mac, where the agent worked:";
  const inSandbox = beforeJoin
    ? "The factory ran sandbox checks before the join, on the agent's commit in its sandbox, and not again on this one:"
    : "The factory ran sandbox checks on this commit, in the agent's sandbox:";
  return [machine ? onMac : inSandbox, ...lines];
}
