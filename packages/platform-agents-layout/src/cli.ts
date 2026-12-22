// `node packages/platform-agents-layout/src/cli.ts [--root <dir>] [--scope repo|user]`
// Prints one line per finding and exits 1, or one `ok` line and exits 0. Anything that stops
// the check from running exits 2 with no `ok` line.

import { formatFinding, verifyAgentsLayout } from "./index.ts";

function usage(message: string): never {
  throw new Error(`${message}. Usage: cli.ts [--root <dir>] [--scope repo|user]`);
}

function main(argv: readonly string[]): number {
  let root = process.cwd();
  let scope: "repo" | "user" = "repo";
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (value === undefined) usage(`${flag} needs a value`);
    if (flag === "--root") root = value;
    else if (flag === "--scope" && (value === "repo" || value === "user")) scope = value;
    else usage(`unknown argument ${flag} ${value}`);
  }
  const report = verifyAgentsLayout(root, { scope, requireClaudeLinks: true });
  if (report.findings.length > 0) {
    process.stdout.write(`${report.findings.map(formatFinding).join("\n")}\n`);
    return 1;
  }
  const absent = [
    ...(report.agentsPresent ? [] : ["no .agents folder"]),
    ...(report.claudePresent ? [] : ["no .claude folder"]),
  ];
  const counts = `${report.skills} skills, ${report.sharedFiles} shared files verified`;
  process.stdout.write(`agents-layout ok (${absent.length > 0 ? `${counts}; ${absent.join(", ")}` : counts})\n`);
  return 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  process.stderr.write(`agents-layout: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 2;
}
