// test-results: a reporter for Node's test runner that writes the result of each test to a file of its own in the folder
// TEST_RESULTS. Node's printed output can't say it: that names no file and no group for a test that passed.
// CI adds it to all its test commands at once, beside the readable reporter, which goes on writing to the log:
//   NODE_OPTIONS='--test-reporter=spec --test-reporter-destination=stdout
//                 --test-reporter=<this file> --test-reporter-destination=stdout'

import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync } from "node:fs";
import { join, relative } from "node:path";
import type { TestEvent } from "node:test/reporters";

/** One line of a results file. */
export interface Result {
  /** From the root of the repository. */
  readonly file: string;
  /** The names of its groups, from the outermost, and its own. */
  readonly path: readonly string[];
  readonly passed: boolean;
}

// Only the commands of CI report. A test that starts Node's test runner itself, or another program, must find the
// environment that it expects.
// biome-ignore lint/suspicious/noUndeclaredEnvVars: it is only taken away, for no cached task.
delete process.env.NODE_OPTIONS;

const { TEST_RESULTS: folder } = process.env;
const root = join(import.meta.dirname, "..");

// biome-ignore lint/correctness/useYield: the readable reporter has the output.
export default async function* testResults(source: AsyncIterable<TestEvent>): AsyncGenerator<string> {
  if (!folder) throw new Error("TEST_RESULTS must name the folder for the results.");
  mkdirSync(folder, { recursive: true });
  const results = join(folder, `${randomUUID()}.jsonl`);
  // Node reports a test right after the start of its group, whatever ran beside it.
  let path: string[] = [];
  for await (const { type, data } of source) {
    if (type === "test:start") path = [...path.slice(0, data.nesting), data.name];
    if (type !== "test:pass" && type !== "test:fail") continue;
    const { nesting, file, skip, todo, details } = data;
    const reason = "error" in details ? Object(details.error).failureType : undefined;
    // Not run, not expected to pass, or red only because of another test.
    if (!file || skip !== undefined || todo !== undefined) continue;
    if (reason === "subtestsFailed" || reason === "cancelledByParent") continue;
    const result: Result = {
      file: relative(root, file),
      path: path.slice(0, nesting + 1),
      passed: type === "test:pass",
    };
    appendFileSync(results, `${JSON.stringify(result)}\n`);
  }
}
