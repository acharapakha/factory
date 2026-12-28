// test-results: a reporter for Node's test runner that writes the result of each test to a file of its own, in the folder
// that its address names. Node's printed output can't say it: that names no file and no group for a test that passed.
// scripts/keep-results.sh adds it beside the readable reporter, which goes on writing to the log.
// It never changes how the tests end. When it can't write, it says so and the rest is missing.

import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync } from "node:fs";
import { join, relative } from "node:path";
import type { TestEvent } from "node:test/reporters";

/** One line of a results file. */
export interface Result {
  /** The file that Node was started with, from the root of the repository. */
  readonly file: string;
  /** The file that holds the test, when that is one it imports. */
  readonly source?: string;
  /** The names of its groups, from the outermost, and its own. */
  readonly path: readonly string[];
  /** Whether the test itself passed. Without this it didn't run, or something else decided. */
  readonly passed?: boolean;
}

// Only the commands of CI report. A test, and what it starts, finds the environment that it has without this.
// biome-ignore lint/suspicious/noUndeclaredEnvVars: this only takes away what CI added.
const options = process.env.NODE_OPTIONS?.replace(
  /--test-reporter=\S+ --test-reporter-destination=stdout --test-reporter=\S*\/test-results\.ts\S* --test-reporter-destination=stdout ?/,
  "",
);
if (options) process.env.NODE_OPTIONS = options;
// biome-ignore lint/suspicious/noUndeclaredEnvVars: as above.
else delete process.env.NODE_OPTIONS;

const root = join(import.meta.dirname, "..");

/** Whether the test itself decided its result. */
function decided({ type, data }: Extract<TestEvent, { type: "test:pass" | "test:fail" }>) {
  if (data.skip !== undefined || data.todo !== undefined || data.details.type === "suite") return false;
  if (type === "test:pass") return true;
  // Not one that failed with a test inside it or in its setup, or that was cut off, perhaps before it began.
  return ["testCodeFailure", "testTimeoutFailure", "uncaughtException", "unhandledRejection"].includes(
    Object(data.details.error).failureType,
  );
}

export default async function* testResults(source: AsyncIterable<TestEvent>): AsyncGenerator<string> {
  let results: string | undefined;
  const attempt = (write: () => void) => {
    try {
      write();
    } catch (error) {
      results = undefined;
      console.error(`The results of the tests can't be kept: ${error}`);
    }
  };
  attempt(() => {
    const folder = new URL(import.meta.url).searchParams.get("to");
    if (!folder) throw new Error("no folder is named");
    mkdirSync(folder, { recursive: true });
    results = join(folder, `${randomUUID()}.jsonl`);
  });
  // Node reports a test right after the start of its group, whatever ran beside it.
  let path: string[] = [];
  for await (const event of source) {
    if (event.type === "test:start") path = [...path.slice(0, event.data.nesting), event.data.name];
    if (event.type !== "test:pass" && event.type !== "test:fail") continue;
    const { nesting, file, entryFile, testId } = event.data;
    // Without an entry file it is the result of a whole file, and without an ID that of a teardown outside any test.
    if (!entryFile || testId === undefined || !results) continue;
    const to = results;
    const result: Result = {
      file: relative(root, entryFile),
      ...(file && file !== entryFile && { source: relative(root, file) }),
      path: path.slice(0, nesting + 1),
      ...(decided(event) && { passed: event.type === "test:pass" }),
    };
    attempt(() => appendFileSync(to, `${JSON.stringify(result)}\n`));
  }
}
