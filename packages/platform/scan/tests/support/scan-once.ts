// Scans stdin once with the pinned binary and prints the findings as JSON. The no-network
// test runs this inside an OS sandbox that denies every network operation.

import { readFileSync } from "node:fs";
import { openScanner } from "../../src/index.ts";
import { binaryPath } from "./fixtures.ts";

const opened = await openScanner({ binaryPath });
if (!opened.ok) throw new Error(JSON.stringify(opened.error));
const result = await opened.value.scan(readFileSync(0));
process.stdout.write(JSON.stringify(result));
