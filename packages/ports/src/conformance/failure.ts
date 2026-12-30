// The locked connector checker can only load built-in modules and the port itself.
import { inspect, isDeepStrictEqual } from "node:util";

function clip(text: string, limit: number): string {
  return text.length <= limit ? text : `${text.slice(0, limit - 1)}…`;
}

const unshowable = "a value that can't be shown";

function oneLine(value: unknown, limit: number, prose = false): string {
  try {
    const inspected = inspect(value, {
      customInspect: false,
      getters: false,
      compact: true,
      breakLength: Infinity,
      maxStringLength: 200,
      maxArrayLength: 20,
      depth: 4,
    });
    const text = prose && typeof value === "string" ? inspected.replace(/^(['"`])(.*)\1/s, "$2") : inspected;
    return clip(
      text.replace(
        /[\p{Cc}\p{Bidi_Control}\u2028\u2029]/gu,
        (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
      ),
      limit,
    );
  } catch {
    return unshowable;
  }
}

export function caseFailure(name: string, error: unknown): string {
  const unexpected = (message: string) => clip(`${name} — expected the case to run, got ${message}`, 400);
  try {
    if (error instanceof ComparisonFailure) return clip(`${name} — ${error.message}`, 400);
    const isError = error instanceof Error;
    const message = isError ? error.message : error;
    const helper =
      typeof message === "string" &&
      error instanceof TypeError &&
      /^(?:(?:harness|under)\.(?!source\b)(?:\w+\.)*(\w+)|webhooks\.(\w+)|(signOut|failQuestion)) is not a function(?:$|\. \(In )/.exec(
        message,
      );
    return helper &&
      /[/\\]src[/\\]conformance[/\\](?:work-source|worker-runtime|provider)\.ts:/.test(
        error.stack?.match(/^\s+at .+$/m)?.[0] ?? "",
      )
      ? clip(`${name} — the stand-in in conformance.ts lacks the function ${helper[1] ?? helper[2] ?? helper[3]}.`, 400)
      : unexpected(oneLine(message, 400, isError));
  } catch {
    return unexpected(unshowable);
  }
}

class ComparisonFailure extends Error {}

export function mismatch(step: string, expected: unknown, given: unknown, relation = ""): never {
  throw new ComparisonFailure(
    `${oneLine(step, 80, true)}: expected ${relation}${oneLine(expected, 74)}, got ${oneLine(given, 74)}`,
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
