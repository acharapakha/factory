import { appendFileSync } from "node:fs";
import { type TestEvent, tap } from "node:test/reporters";
import { required, unverified } from "../packages/testkit/isolation-manifest.ts";

export default async function* isolationReport(source: AsyncIterable<TestEvent>) {
  const outcomes = new Map<string, string>();

  async function* observe() {
    for await (const event of source) {
      if ((event.type === "test:pass" || event.type === "test:fail") && event.data.nesting === 0) {
        const { name, skip, todo } = event.data;
        if (required.includes(name)) {
          const outcome = skip || todo ? "SKIPPED" : event.type === "test:pass" ? "PASSED" : "FAILED";
          outcomes.set(name, outcomes.has(name) ? "DUPLICATE" : outcome);
        }
      }
      yield event;
    }
  }

  yield* tap(observe());
  const lines = required.map((name) => {
    const outcome = outcomes.get(name) ?? "MISSING";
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
