// Reads the result file of `bun test --reporter=junit` and fails unless every required isolation proof ran once and
// passed, and nothing in the run failed or was left out.
import { appendFileSync, readFileSync } from "node:fs";
import { isolationProofs, required, unverified } from "@acharapakha/factory-testkit/isolation-manifest";

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const plain = (text: string) =>
  text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (whole, hex, decimal, name) => {
    if (hex || decimal) return String.fromCodePoint(Number.parseInt(hex ?? decimal, hex ? 16 : 10));
    return ENTITIES[name] ?? whole;
  });

type Part = keyof typeof isolationProofs;

const attribute = (attributes: string, key: string) =>
  plain(new RegExp(`\\s${key}="([^"]*)"`).exec(attributes)?.[1] ?? "");

export function isolationReport(xml: string, part?: Part): { complete: boolean; lines: string[] } {
  const sources = new Map(
    Object.entries(part === undefined ? {} : isolationProofs[part]).flatMap(([file, names]) =>
      names.map((name: string) => [name, file] as const),
    ),
  );
  const expected = part === undefined ? required : [...sources.keys()];
  const outcomes = new Map<string, string>();
  const problems: string[] = [];
  function record(attributes: string, outcome: string) {
    const name = attribute(attributes, "name");
    if (!required.includes(name)) {
      if (outcome !== "PASSED") problems.push(`Isolation test: ${outcome} — ${name}`);
      return;
    }
    const file = attribute(attributes, "file");
    const source = sources.get(name);
    if (part !== undefined && (source === undefined || (file !== source && !file.endsWith(`/${source}`)))) {
      problems.push(`Isolation proof: UNEXPECTED — ${name} (${file || "unknown file"})`);
      return;
    }
    outcomes.set(name, outcomes.has(name) ? "DUPLICATE" : outcome);
  }
  for (const [, attributes = "", body = ""] of xml.matchAll(/<testcase\b([^>]*?)(?:\/>|>(.*?)<\/testcase>)/gs)) {
    record(attributes, /<(?:failure|error)\b/.test(body) ? "FAILED" : /<skipped\b/.test(body) ? "SKIPPED" : "PASSED");
  }
  // Bun nests a conformance group inside its file suite and counts its cases on the group.
  for (const [, attributes = ""] of xml.matchAll(/<testsuite\b([^>]*)>/g)) {
    if (!required.includes(attribute(attributes, "name"))) continue;
    const outcome =
      Number(attribute(attributes, "failures")) > 0
        ? "FAILED"
        : Number(attribute(attributes, "skipped")) > 0
          ? "SKIPPED"
          : Number(attribute(attributes, "tests")) > 0
            ? "PASSED"
            : "MISSING";
    record(attributes, outcome);
  }
  if (!xml.trimEnd().endsWith("</testsuites>")) problems.push("Isolation report is incomplete.");
  const complete = problems.length === 0 && expected.every((name) => outcomes.get(name) === "PASSED");
  return {
    complete,
    lines: [
      ...expected.map((name) => `Isolation proof: ${outcomes.get(name) ?? "MISSING"} — ${name}`),
      ...problems,
      ...(part === "load" ? [] : unverified).map((name) => `Isolation proof: UNVERIFIED — ${name}`),
    ],
  };
}

if (import.meta.main) {
  const part = process.argv[3];
  if (part !== undefined && part !== "storage" && part !== "load") throw new Error("Unknown isolation report part");
  const { complete, lines } = isolationReport(readFileSync(process.argv[2] ?? "", "utf8"), part);
  console.log(lines.join("\n"));
  if (!complete) {
    console.error("Not every isolation proof ran once and passed.");
    process.exitCode = 1;
  }
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: GitHub Actions sets this for the live proofs.
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary) appendFileSync(summary, lines.map((line) => `- ${line}\n`).join(""));
}
