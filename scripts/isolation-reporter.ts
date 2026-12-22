import { appendFileSync } from "node:fs";
import { type TestEvent, tap } from "node:test/reporters";
import { required, unverified } from "@acharapakha/factory-testkit/isolation-manifest";

export default async function* isolationReport(source: AsyncIterable<TestEvent>) {
  const outcomes = new Map<string, string>();
  let runPassed = false;
  let hasSkippedTest = false;

  async function* observe() {
    for await (const event of source) {
      if (event.type === "test:pass" || event.type === "test:fail") {
        const { name, nesting, skip, todo } = event.data;
        const skipped = (skip !== undefined && skip !== false) || (todo !== undefined && todo !== false);
        hasSkippedTest ||= skipped;
        if (nesting === 0 && required.includes(name)) {
          const outcome = skipped ? "SKIPPED" : event.type === "test:pass" ? "PASSED" : "FAILED";
          outcomes.set(name, outcomes.has(name) ? "DUPLICATE" : outcome);
        }
      } else if (event.type === "test:summary" && event.data.file === undefined) {
        const { success, counts } = event.data;
        runPassed = success && counts.skipped === 0 && counts.todo === 0 && counts.cancelled === 0;
      }
      yield event;
    }
  }

  yield* tap(observe());
  const complete = runPassed && !hasSkippedTest;
  if (!complete) process.exitCode = 1;
  const lines = required.map((name) => {
    const observed = outcomes.get(name) ?? "MISSING";
    // The run summary does not attribute incomplete subtests to individual proofs.
    const outcome = observed === "PASSED" && !complete ? "INCOMPLETE" : observed;
    if (outcome !== "PASSED") process.exitCode = 1;
    return `Isolation proof: ${outcome} — ${name}`;
  });
  lines.push(...unverified.map((name) => `Isolation proof: UNVERIFIED — ${name}`));
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: The CI shell runs this reporter outside Turbo.
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary) {
    appendFileSync(summary, lines.map((line) => `- ${line}\n`).join(""));
  }
  yield lines.map((line) => `# ${line}\n`).join("");
}
