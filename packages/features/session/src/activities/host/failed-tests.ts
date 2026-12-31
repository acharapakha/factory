// Names the failed tests of `bun test` with their messages from its JUnit reports.
import { stripVTControlCharacters } from "node:util";

interface Failure {
  /** The first line of the name, as it is shown. */
  readonly name: string;
  readonly reason: string;
  /** What the name and the reason were cut from, for the scan. */
  readonly source: string;
}

/** A longer message is left out, since the scan has a limit, too. */
const MAX_MESSAGE = 64 * 1024;
const MAX_SHOWN = 300;
const LEFT_OUT = "Left out: file names, stack traces and all but the first line of each message.";

export const cleanText = (bytes: Uint8Array | string) =>
  stripVTControlCharacters(Buffer.from(bytes).toString()).replace(/(?![\n\t])\p{Cc}/gu, "");

/** The first line, up to the limit. */
function cut(text: string) {
  const [line = ""] = text.trim().split("\n");
  const bytes = Buffer.from(line);
  if (bytes.length <= MAX_SHOWN) return line;
  // A character that the limit splits becomes a replacement sign at the end.
  return `${bytes
    .subarray(0, MAX_SHOWN)
    .toString()
    .replace(/\uFFFD$/, "")}…`;
}

const SIGNS: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const attribute = (tag: string, name: string) =>
  new RegExp(` ${name}="([^"]*)"`)
    .exec(tag)?.[1]
    ?.replace(/&(?:#(\d{1,4})|(\w{2,4}));/g, (all, number, sign) =>
      number ? String.fromCodePoint(Number(number)) : (SIGNS[sign] ?? all),
    ) ?? "";

/** The report says only that a test timed out. Bun prints the limit below the result line with the same name and time. */
const TIMED_OUT =
  /^\(fail\) (.*?)(?: \(attempt \d+\))? \[([\d.]+)ms\]\n {2}\^ this test timed out after ([\d.]{1,20}ms)\.$/gm;
function timeoutReason(name: string, ms: number, printedLimits: readonly RegExpExecArray[]) {
  // The output rounds to a hundredth, and the report to a thousandth.
  for (const [, printed = "", time, limit] of printedLimits)
    if (cut(printed) === name && Math.abs(Number(time) - ms) < 0.0055) return `This test timed out after ${limit}.`;
  return "This test ran into its time limit. The output doesn't say which one.";
}

/** Every failed test in the reports of one or more runs. */
function reported(report: string, output: string): Failure[] {
  // Runs that write at the same time can mix their reports, and then a message could get to another test.
  if (!/^(?:<testsuites<\/testsuites)+$/.test((report.match(/<\/?testsuites/g) ?? []).join(""))) return [];
  const printedLimits = [...output.matchAll(TIMED_OUT)];
  const failures: Failure[] = [];
  // The outermost suite is the file, and the others are its describe blocks.
  const suites: string[] = [];
  let test = "";
  let ms = 0;
  for (const [tag, kind] of report.matchAll(/<(\/?testsuite|testcase|failure)(?= |>)[^<>]*>/g)) {
    if (kind === "/testsuite") suites.pop();
    else if (kind === "testsuite") {
      if (!tag.endsWith("/>")) suites.push(attribute(tag, "name"));
    } else if (kind === "testcase") {
      test = [...suites.slice(1), attribute(tag, "name")].join(" > ");
      ms = Number(attribute(tag, "time")) * 1000;
    } else {
      const type = attribute(tag, "type");
      const name = cut(cleanText(test));
      const message = [type, attribute(tag, "message")].filter(Boolean).join(": ");
      const long = message.length > MAX_MESSAGE;
      // An error that the test threw has a stack trace, so its tag isn't empty.
      const reason =
        type === "TimeoutError" && tag.endsWith("/>")
          ? timeoutReason(name, ms, printedLimits)
          : long
            ? "Its message is left out: it is longer than 64 KiB."
            : cut(cleanText(message));
      failures.push({ name, reason, source: long ? test : `${test}\n${message}` });
    }
  }
  return failures;
}

/** How many failed tests the runs counted at their end. */
const counted = (output: string) =>
  [...output.matchAll(/^(?: *(\d+) fail|Bailed out after (\d+) failures?)$/gm)].reduce(
    (sum, [, failed, bailed]) => sum + Number(failed ?? bailed),
    0,
  );

/**
 * The first failed tests in the reports with their reasons, the number of the others, and what this was cut from.
 * A test can print anything, so the output adds only time limits and the number of failures that no report names.
 */
export function describeFailures(output: string, report: string, maxBytes: number) {
  const failures = reported(report, output);
  const unnamed = counted(output) - failures.length;
  const shown: string[] = [];
  // The numbers of the others need some room, too.
  let room = maxBytes - Buffer.byteLength(LEFT_OUT) - 120;
  for (const { name, reason } of failures) {
    const entry = `(fail) ${name}${reason && `\n  ${reason}`}`;
    room -= Buffer.byteLength(entry) + 1;
    if (room < 0) break;
    shown.push(entry);
  }
  const named = shown.length;
  if (failures.length > named) shown.push(`${failures.length - named} more failed.`);
  if (unnamed > 0) shown.push(`${unnamed} ${named ? "more " : ""}failed: no report names them.`);
  if (named) shown.push(LEFT_OUT);
  return { named, text: shown.join("\n"), sources: failures.slice(0, named).map(({ source }) => source) };
}
