// The scenario file: several machine instances driven by one ordered list of steps, with the
// properties the run must show. Read with its shape checked, so a typo fails before any step runs.

import { isRecord, type Parsed } from "./machine.ts";

export type Guards = Readonly<Record<string, boolean>>;
/** An invocation row key, `[approval alias, step scope]`. */
export type RowKey = readonly [string, string];

export interface Instance {
  /** The machine's name. */
  readonly m: string;
  /** Start state; the machine's initial state when absent. */
  readonly from?: string | undefined;
  /** The invocation row this instance writes, for an effect step. */
  readonly inv?: RowKey | undefined;
  /** For an approval: the step scopes it covers; `scopes_remain` is derived from their rows. */
  readonly scopes?: readonly string[] | undefined;
}

export type Step =
  | {
      readonly kind: "event";
      readonly id?: string | undefined;
      readonly i: string;
      readonly e: string;
      readonly g?: Guards | undefined;
      readonly expect?: string | undefined;
      readonly reject?: boolean | undefined;
      readonly note?: string | undefined;
    }
  | { readonly kind: "note"; readonly id?: string | undefined; readonly note: string }
  | {
      readonly kind: "assert";
      readonly id?: string | undefined;
      readonly assert: Readonly<Record<string, string>>;
      readonly why?: string | undefined;
    }
  | {
      readonly kind: "assertInv";
      readonly id?: string | undefined;
      readonly assertInv: Readonly<Record<string, string>>;
      readonly why?: string | undefined;
    }
  | {
      readonly kind: "bind";
      readonly id?: string | undefined;
      readonly bind: string;
      readonly inv: RowKey;
      readonly note?: string | undefined;
    }
  | {
      readonly kind: "finalCheck";
      readonly id?: string | undefined;
      readonly finalCheck: Readonly<Record<string, boolean>>;
      readonly auth?: string | undefined;
      readonly step?: string | undefined;
      readonly op?: string | undefined;
      readonly inv?: RowKey | undefined;
      readonly g?: Guards | undefined;
      readonly expect?: Readonly<Record<string, string>> | undefined;
      readonly note?: string | undefined;
    };

export interface MustHold {
  readonly text: string;
  readonly verdict: string;
  readonly why: string;
}

export interface Scenario {
  readonly id: string;
  readonly source: string;
  readonly title: string;
  readonly instances: Readonly<Record<string, Instance>>;
  readonly steps: readonly Step[];
  readonly mustHold: readonly MustHold[];
  /**
   * Rerun with the row `dropRow` deleted when the run reaches the step whose id is `afterStep`
   * (the steps before it have run); the rerun must fail.
   */
  readonly negative?: { readonly dropRow: string; readonly afterStep: string } | undefined;
}

class ShapeError extends Error {}

function fail(message: string): never {
  throw new ShapeError(message);
}

function only(value: Record<string, unknown>, allowed: readonly string[], where: string): void {
  const extra = Object.keys(value).filter((key) => !allowed.includes(key));
  if (extra.length > 0) fail(`${where}: unknown key ${extra.map((k) => `"${k}"`).join(", ")}`);
}

function str(value: unknown, where: string): string {
  return typeof value === "string" ? value : fail(`${where} is not a string`);
}

function optStr(value: unknown, where: string): string | undefined {
  return value === undefined ? undefined : str(value, where);
}

function record<T>(value: unknown, where: string, item: (v: unknown, w: string) => T): Record<string, T> {
  if (!isRecord(value)) fail(`${where} is not an object`);
  const out: Record<string, T> = {};
  for (const [key, v] of Object.entries(value)) out[key] = item(v, `${where}.${key}`);
  return out;
}

const bool = (value: unknown, where: string): boolean =>
  typeof value === "boolean" ? value : fail(`${where} is not true or false`);

function rowKey(value: unknown, where: string): RowKey {
  if (Array.isArray(value) && value.length === 2) return [str(value[0], `${where}[0]`), str(value[1], `${where}[1]`)];
  return fail(`${where} is not [approval, scope]`);
}

function step(raw: unknown, where: string): Step {
  if (!isRecord(raw)) fail(`${where} is not an object`);
  const id = optStr(raw.id, `${where}.id`);
  if ("finalCheck" in raw) {
    only(raw, ["id", "finalCheck", "auth", "step", "op", "inv", "g", "expect", "note"], where);
    return {
      kind: "finalCheck",
      id,
      finalCheck: record(raw.finalCheck, `${where}.finalCheck`, bool),
      auth: optStr(raw.auth, `${where}.auth`),
      step: optStr(raw.step, `${where}.step`),
      op: optStr(raw.op, `${where}.op`),
      inv: raw.inv === undefined ? undefined : rowKey(raw.inv, `${where}.inv`),
      g: raw.g === undefined ? undefined : record(raw.g, `${where}.g`, bool),
      expect: raw.expect === undefined ? undefined : record(raw.expect, `${where}.expect`, str),
      note: optStr(raw.note, `${where}.note`),
    };
  }
  if ("bind" in raw) {
    only(raw, ["id", "bind", "inv", "note"], where);
    return {
      kind: "bind",
      id,
      bind: str(raw.bind, `${where}.bind`),
      inv: rowKey(raw.inv, `${where}.inv`),
      note: optStr(raw.note, `${where}.note`),
    };
  }
  if ("assertInv" in raw) {
    only(raw, ["id", "assertInv", "why"], where);
    return {
      kind: "assertInv",
      id,
      assertInv: record(raw.assertInv, `${where}.assertInv`, str),
      why: optStr(raw.why, `${where}.why`),
    };
  }
  if ("assert" in raw) {
    only(raw, ["id", "assert", "why"], where);
    return {
      kind: "assert",
      id,
      assert: record(raw.assert, `${where}.assert`, str),
      why: optStr(raw.why, `${where}.why`),
    };
  }
  if ("i" in raw) {
    only(raw, ["id", "i", "e", "g", "expect", "reject", "note"], where);
    return {
      kind: "event",
      id,
      i: str(raw.i, `${where}.i`),
      e: str(raw.e, `${where}.e`),
      g: raw.g === undefined ? undefined : record(raw.g, `${where}.g`, bool),
      expect: optStr(raw.expect, `${where}.expect`),
      reject: raw.reject === undefined ? undefined : bool(raw.reject, `${where}.reject`),
      note: optStr(raw.note, `${where}.note`),
    };
  }
  if ("note" in raw) {
    only(raw, ["id", "note"], where);
    return { kind: "note", id, note: str(raw.note, `${where}.note`) };
  }
  return fail(`${where} is no known step (event, note, assert, assertInv, bind or finalCheck)`);
}

export function parseScenario(json: unknown): Parsed<Scenario> {
  try {
    if (!isRecord(json)) fail("not a JSON object");
    only(json, ["id", "source", "title", "instances", "steps", "mustHold", "negative"], "scenario");
    const instances = record(json.instances, "instances", (raw, where): Instance => {
      if (!isRecord(raw)) fail(`${where} is not an object`);
      only(raw, ["m", "from", "inv", "scopes"], where);
      const scopes = raw.scopes;
      return {
        m: str(raw.m, `${where}.m`),
        from: optStr(raw.from, `${where}.from`),
        inv: raw.inv === undefined ? undefined : rowKey(raw.inv, `${where}.inv`),
        scopes:
          scopes === undefined
            ? undefined
            : Array.isArray(scopes)
              ? scopes.map((s, n) => str(s, `${where}.scopes[${n}]`))
              : fail(`${where}.scopes is not an array`),
      };
    });
    const steps = Array.isArray(json.steps)
      ? json.steps.map((s, n) => step(s, `steps[${n}]`))
      : fail("steps is not an array");
    const mustHold = Array.isArray(json.mustHold)
      ? json.mustHold.map((h, n): MustHold => {
          const where = `mustHold[${n}]`;
          if (!isRecord(h)) fail(`${where} is not an object`);
          only(h, ["text", "verdict", "why"], where);
          return {
            text: str(h.text, `${where}.text`),
            verdict: str(h.verdict, `${where}.verdict`),
            why: str(h.why, `${where}.why`),
          };
        })
      : fail("mustHold is not an array");
    const neg = json.negative;
    let negative: Scenario["negative"];
    if (neg !== undefined) {
      if (!isRecord(neg)) fail("negative is not an object");
      only(neg, ["dropRow", "afterStep"], "negative");
      negative = { dropRow: str(neg.dropRow, "negative.dropRow"), afterStep: str(neg.afterStep, "negative.afterStep") };
      const target = negative.afterStep;
      if (!steps.some((s) => s.id === target)) fail(`negative.afterStep: no step has id "${target}"`);
    }
    return {
      ok: true,
      value: {
        id: str(json.id, "id"),
        source: str(json.source, "source"),
        title: str(json.title, "title"),
        instances,
        steps,
        mustHold,
        negative,
      },
    };
  } catch (error) {
    if (error instanceof ShapeError) return { ok: false, error: error.message };
    throw error;
  }
}
