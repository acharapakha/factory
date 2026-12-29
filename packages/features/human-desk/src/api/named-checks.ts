// How the commands that the ticket names ended on the commit of an approval, as its change summary stored it.
// For a joined change these are the results on the agent's commit before the join.
import type { ChangeSummary } from "@acharapakha/factory-contracts";

export function checkLines(
  checks: ChangeSummary["checks"],
  quoted: (text: string) => string,
  beforeJoin = false,
  withOutput = false,
): string[] {
  if (!checks?.length) return ["The factory ran none of the ticket's commands on this commit."];
  const reasons = { time_limit: "time limit", output_limit: "output limit", sandbox_failed: "sandbox failed" } as const;
  const lines = checks.flatMap(({ command, end, oldCode, output }) => {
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
    if (!withOutput || end.variant !== "exited" || end.exitCode === 0) return [line];
    if (output === undefined) return [line, "    Its output is not shown."];
    return [line, ...(output ? output.split("\n").map((each) => `    ${quoted(each)}`) : [])];
  });
  const heading = beforeJoin
    ? "The factory ran the ticket's own commands before the join, on the agent's commit in its sandbox, and not again on this one:"
    : "The factory ran the ticket's own commands on this commit, in the agent's sandbox:";
  return [heading, ...lines];
}
