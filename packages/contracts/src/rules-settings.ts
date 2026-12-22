import type { RuleViolation } from "./rules.ts";

export const SETTINGS_RULES = ["connector-registration", "settings-challenge-outcome"] as const;

const registeredPorts = new Map([
  ["connector-github", "code-host"],
  ["connector-linear", "work-source"],
  ["connector-secrets-file", "secret-store"],
]);

function record(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function settingsRules(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  const { connector, port, slot, config, configDigest, enrollmentGeneration, challengeId, subject, state } = node;
  const out: RuleViolation[] = [];
  if (typeof connector === "string" && typeof slot === "string" && typeof port === "string") {
    const prepared = record(config) && typeof config.variant === "string";
    const selected = typeof configDigest === "string" && typeof enrollmentGeneration === "number";
    // Unknown registrations are rejected by the schema.
    const expectedPort = registeredPorts.get(connector);
    if ((prepared || selected) && expectedPort && port !== expectedPort)
      out.push({ rule: "connector-registration", path: `${path}/port`, what: "Port must match the connector" });
    if (prepared && expectedPort && config.variant !== connector)
      out.push({
        rule: "connector-registration",
        path: `${path}/config`,
        what: "Configuration must match the connector",
      });
  }
  if (typeof challengeId === "string" && record(subject) && "targetCommandId" in subject) {
    const verified = state === "verified";
    const hasProof = node.stepUpProof !== undefined;
    const hasGrant = node.privilegedGrantRef !== undefined;
    if (verified !== hasProof || (verified && subject.variant === "privileged_grant") !== hasGrant)
      out.push({
        rule: "settings-challenge-outcome",
        path,
        what: "A verified challenge carries a proof and a grant only for a grant subject",
      });
  }
  return out;
}
