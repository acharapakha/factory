import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { fail, ok, record } from "./transport.ts";

// Pin the reviewed schema and filter, independently of the supplied profile directory.
// Formatting and JSON object key order do not affect a pin or an operation digest.
const schemaDigest = "169af358317b170e10b917b75b037cbad1115dc4a7399dbd611405812058a19b";
const filterDigest = "1bb2d830f91c1acd78dfe13e73de120c6d1fd2f6963a666617c40d29396f97d2";

export function digest(value: unknown): string {
  const json = JSON.stringify(value, (_, item: unknown) =>
    record(item)
      ? Object.fromEntries(
          Object.keys(item)
            .sort()
            .map((key) => [key, item[key]]),
        )
      : item,
  );
  return createHash("sha256").update(json).digest("hex");
}

interface Profile {
  user: string;
  hostname: string;
  entrypoint: string;
  providerLaunch: Record<"sandbox-claude" | "sandbox-codex", string>;
  readOnlyRootFilesystem: boolean;
  tmpfs: { target: string; options: string }[];
  capDrop: string[];
  limits: { pids: number; cpus: number; memory: string; shm: string };
  runtimeMounts: { masked: string[]; readOnly: string[] };
  exceptions: {
    "sandbox-agy": (
      | { seccompAllow: Record<string, unknown> }
      | { seccompNarrow: { names: string[]; from: unknown[]; to: unknown[] } }
      | { appArmor: string }
      | { unmaskPaths: string }
    )[];
  };
}

// Only the pinned schema's closed objects, constants, strings and fixed exceptions tuple.
function matchesProfile(profile: unknown, schema: unknown): profile is Profile {
  if (!record(schema) || digest(schema) !== schemaDigest || !record(schema.$defs)) return false;
  const defs = schema.$defs;
  function matches(value: unknown, rule: unknown): boolean {
    if (rule === true) return true;
    if (!record(rule)) return false;
    if ("const" in rule) return isDeepStrictEqual(value, rule.const);
    if (rule.$ref === "#/$defs/reason") return matches(value, defs.reason);
    if (rule.type === "string") return typeof value === "string" && (rule.pattern === undefined || /\S/.test(value));
    if (rule.type === "array") {
      const tuple = rule.prefixItems;
      return (
        Array.isArray(tuple) &&
        Array.isArray(value) &&
        value.length === tuple.length &&
        tuple.every((item: unknown, i) => matches(value[i], item))
      );
    }
    if (!record(value) || !record(rule.properties)) return false;
    const properties = rule.properties;
    if (rule.$ref === "#/$defs/allow")
      return matches(value, defs.allow) && matches(value.seccompAllow, properties.seccompAllow);
    return (
      Array.isArray(rule.required) &&
      rule.required.every((key: string) => Object.hasOwn(value, key)) &&
      Object.entries(value).every(([key, item]) => Object.hasOwn(properties, key) && matches(item, properties[key]))
    );
  }
  return matches(profile, schema);
}

export const invalid = (field: string) => fail({ kind: "invalid_spec", field, reason: `expected a valid ${field}` });

export function loadProfile(dir: string) {
  let file = "profile.schema.json";
  function read(): unknown {
    return JSON.parse(readFileSync(join(dir, file), "utf8"));
  }
  try {
    const schema = read();
    file = "profile.json";
    const profile = read();
    if (!matchesProfile(profile, schema)) return invalid(file);
    file = "seccomp.json";
    const filter = read();
    if (
      !record(filter) ||
      digest(filter) !== filterDigest ||
      filter.defaultAction !== "SCMP_ACT_ERRNO" ||
      !Array.isArray(filter.syscalls) ||
      !filter.syscalls.length
    )
      return invalid(file);
    const strict = JSON.stringify(filter);
    const rules: unknown[] = filter.syscalls;
    for (const exception of profile.exceptions["sandbox-agy"]) {
      if ("seccompNarrow" in exception) {
        const { names, from, to } = exception.seccompNarrow;
        const matches = rules.filter(
          (rule) => record(rule) && isDeepStrictEqual([rule.names, rule.args], [names, from]),
        );
        const [match] = matches;
        if (matches.length !== 1 || !record(match)) return invalid(file);
        match.args = to;
      }
      if ("seccompAllow" in exception) rules.push({ ...exception.seccompAllow, action: "SCMP_ACT_ALLOW" });
    }
    if (!rules.every((rule) => record(rule) && (rule.action === "SCMP_ACT_ALLOW" || rule.action === "SCMP_ACT_ERRNO")))
      return invalid(file);
    return ok({ profile, strict, agy: JSON.stringify(filter) });
  } catch {
    return invalid(file);
  }
}
