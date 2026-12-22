import { checkRules } from "@acharapakha/factory-contracts";

/** The shape of `T` with branded strings and numbers as plain ones, as a test writes them. */
type Plain<T> = T extends string
  ? string
  : T extends number
    ? number
    : T extends readonly (infer U)[]
      ? Plain<U>[]
      : T extends object
        ? { [K in keyof T]: Plain<T[K]> }
        : T;

/** Fields a test sets on a built value; each replaces the default whole. */
export type Overrides<T> = { [K in keyof T]?: Plain<T[K]> };

interface Validator<T> {
  (data: unknown): data is T;
  errors?: readonly { instancePath: string; message?: string }[] | null;
}

/**
 * Applies the overrides to the defaults and returns the value only if the contract accepts it:
 * its generated validator (which also brands its IDs) and every cross-field rule. Throws otherwise.
 */
export function build<T>(name: string, validate: Validator<T>, defaults: object, overrides: object): T {
  const value: unknown = { ...defaults, ...overrides };
  if (!validate(value)) {
    const why = (validate.errors ?? []).map((e) => `${e.instancePath || "/"} ${e.message ?? "invalid"}`);
    throw new Error(`${name} builder: the schema rejects the value: ${why.join("; ")}`);
  }
  const violations = checkRules(value);
  if (violations.length > 0)
    throw new Error(
      `${name} builder: ${violations.map((v) => `rule ${v.rule} at ${v.path || "/"}: ${v.what}`).join("; ")}`,
    );
  return value;
}
