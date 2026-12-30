// The locked connector checker can only load built-in modules and the port itself.
import { inspect, isDeepStrictEqual } from "node:util";
import { credentialEncodings } from "./credential-encodings.ts";
import { CANARIES, LEAKS } from "./work-source-canaries.ts";

const canaryForms = [
  ...LEAKS,
  Buffer.from(CANARIES.binarySecret).toString("hex").match(/../g)?.join(" ") ?? "",
  ...Object.values(CANARIES).flatMap((value) =>
    credentialEncodings(typeof value === "string" ? Buffer.from(value) : value),
  ),
]
  .flatMap((value) => [value, JSON.stringify(value).slice(1, -1), inspect(value).slice(1, -1)])
  .filter((value) => value.length >= 8);

const withheld = "[secret canary withheld]";

export function withoutCanaries(text: string): string {
  return canaryForms.some((form) => text.includes(form)) ? withheld : text;
}

function clip(text: string, limit: number): string {
  return text.length <= limit ? text : `${text.slice(0, limit - 1)}…`;
}

const oneLine = (text: string) => text.replace(/\s*[\r\n\u2028\u2029]+\s*/g, " ");

export function caseFailure(name: string, error: unknown): string {
  if (error instanceof ComparisonFailure) {
    const message = error.message;
    if (message.startsWith("operation result:")) {
      const location = error.stack
        ?.match(/[/\\]work-source\.ts:\d+/g)?.[1]
        ?.split(":")
        .at(-1);
      if (location) return clip(`${name} — conformance case line ${location}, ${message}`, 400);
    }
    return clip(`${name} — ${message}`, 400);
  }
  const message = oneLine(
    withoutCanaries(error instanceof Error ? error.message : inspect(error, { customInspect: false })),
  );
  const helper =
    error instanceof TypeError &&
    /[/\\]src[/\\]conformance[/\\](?:work-source|worker-runtime|provider)\.ts:/.test(
      error.stack?.match(/^\s+at .+$/m)?.[0] ?? "",
    ) &&
    /^(?:(?:harness|under)\.(?!source\b)(?:\w+\.)*(\w+)|webhooks\.(\w+)|(signOut|failQuestion)) is not a function(?:$|\. \(In )/.exec(
      message,
    );
  return clip(
    `${name} — ${helper ? `the stand-in in conformance.ts lacks the function ${helper[1] ?? helper[2] ?? helper[3]}.` : `expected the case to run, got ${message}`}`,
    400,
  );
}

class ComparisonFailure extends Error {}

export function mismatch(step: string, expected: unknown, given: unknown, relation = ""): never {
  const show = (value: unknown) => {
    if (typeof value === "string" && withoutCanaries(value) === withheld) return withheld;
    return oneLine(
      withoutCanaries(
        inspect(value, {
          customInspect: false,
          getters: false,
          compact: true,
          breakLength: Infinity,
          maxStringLength: Infinity,
          maxArrayLength: Infinity,
          depth: Infinity,
        }),
      ),
    );
  };
  const want = show(expected);
  const got = show(given);
  // If two long representations share a prefix, show the part where they first differ.
  let start = 0;
  while (start < want.length && start < got.length && want[start] === got[start]) start++;
  const display = (value: string) => clip(start > 55 ? `…${value.slice(start - 20)}` : value, 74);
  throw new ComparisonFailure(
    `${clip(oneLine(withoutCanaries(step)), 80)}: expected ${relation}${display(want)}, got ${display(got)}`,
  );
}

const checks = {
  "===": (given, expected) => given === expected,
  "!==": (given, expected) => given !== expected,
  same: Object.is,
  "not same": (given, expected) => !Object.is(given, expected),
  "deep equal": isDeepStrictEqual,
  "not deep equal": (given, expected) => !isDeepStrictEqual(given, expected),
  ">=": (given, expected) => (given as number) >= (expected as number),
  ">": (given, expected) => (given as number) > (expected as number),
  "<=": (given, expected) => (given as number) <= (expected as number),
  "<": (given, expected) => (given as number) < (expected as number),
  includes: (given, expected) => (given as readonly unknown[]).includes(expected),
  "not includes": (given, expected) => !(given as readonly unknown[]).includes(expected),
  has: (given, expected) => (given as ReadonlySet<unknown>).has(expected),
  "not has": (given, expected) => !(given as ReadonlySet<unknown>).has(expected),
  test: (given, expected) => (given as RegExp).test(expected as string),
} satisfies Record<string, (given: unknown, expected: unknown) => boolean>;

const relations: Partial<Record<keyof typeof checks, string>> = {
  "!==": "anything except ",
  "not same": "anything except ",
  "not deep equal": "anything except ",
  ">=": "at least ",
  ">": "more than ",
  "<=": "at most ",
  "<": "less than ",
  includes: "containing ",
  "not includes": "without ",
  has: "containing ",
  "not has": "without ",
};

export function compare<T>(given: unknown, check: "===", expected: T, step: string): asserts given is T;
export function compare<T>(
  given: T,
  check: "!==",
  expected: undefined,
  step: string,
): asserts given is Exclude<T, undefined>;
export function compare(given: unknown, check: keyof typeof checks, expected: unknown, step: string): void;
export function compare(given: unknown, check: keyof typeof checks, expected: unknown, step: string): void {
  if (checks[check](given, expected)) return;
  if (check === "test") mismatch(step, given, expected, "matching ");
  mismatch(step, expected, given, relations[check]);
}
