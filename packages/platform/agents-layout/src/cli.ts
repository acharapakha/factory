// `node packages/platform/agents-layout/src/cli.ts [--root <dir>] [--scope repo|user]`
// Prints one line per finding and exits 1, or one `ok` line and exits 0. Anything that stops
// the check from running exits 2 with no `ok` line.

import { runLayout } from "./index.ts";

const result = runLayout(process.argv.slice(2));
process.stdout.write(result.stdout);
process.stderr.write(result.stderr);
process.exitCode = result.status;
