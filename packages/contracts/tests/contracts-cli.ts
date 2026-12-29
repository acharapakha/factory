import { writeBaselines } from "../scripts/baseline.ts";
import type { runChecks } from "../scripts/checks.ts";
import { main } from "../scripts/cli.ts";

export async function runCli(args: readonly string[], check?: typeof runChecks) {
  let stdout = "";
  let stderr = "";
  const status = await main(
    args,
    {
      stdout: (text) => {
        stdout += text;
      },
      stderr: (text) => {
        stderr += text;
      },
    },
    {
      ...(check ? { check } : {}),
      baseline: (root) => writeBaselines(root, (value) => JSON.stringify(value, null, 2)),
    },
  );
  return { status, stdout, stderr };
}
