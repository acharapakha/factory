import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { fail, ok, record } from "./transport.ts";

// Pin the reviewed schema and filter, independently of the supplied profile directory.
// Formatting and JSON object key order do not affect a pin or an operation digest.
const schemaDigest = "8d6588e5247e20c8e387a0048bf12c853f7aba7241a27715fd057fc63f87e3bc";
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
  readOnlyRootFilesystem: boolean;
  tmpfs: { target: string; options: string }[];
  capDrop: string[];
  limits: { pids: number; cpus: number; memory: string; shm: string };
  runtimeMounts: { masked: string[]; readOnly: string[] };
}

// Only what the pinned schema uses: closed objects, constants and strings.
function matchesProfile(profile: unknown, schema: unknown): profile is Profile {
  if (!record(schema) || digest(schema) !== schemaDigest) return false;
  function matches(value: unknown, rule: unknown): boolean {
    if (!record(rule)) return false;
    if ("const" in rule) return isDeepStrictEqual(value, rule.const);
    if (rule.type === "string") return typeof value === "string";
    if (!record(value) || !record(rule.properties)) return false;
    const properties = rule.properties;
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
    const rules: unknown[] = filter.syscalls;
    if (!rules.every((rule) => record(rule) && (rule.action === "SCMP_ACT_ALLOW" || rule.action === "SCMP_ACT_ERRNO")))
      return invalid(file);
    return ok({ profile, seccomp: JSON.stringify(filter) });
  } catch {
    return invalid(file);
  }
}
