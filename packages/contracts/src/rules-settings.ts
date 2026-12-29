import { settingsKeyMeta } from "../generated/settings/keys.ts";
import type { RuleViolation } from "./rules.ts";

export const SETTINGS_RULES = [
  "connector-registration",
  "configuration-repo-host",
  "settings-challenge-outcome",
  "settings-grant-path",
] as const;

const citedKeys = new Set(
  Object.entries(settingsKeyMeta)
    .filter(([, meta]) => meta.widenGate === "t3_citation")
    .map(([key]) => key),
);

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
    // A project configuration may name a connector that isn't known here. Opening it checks that it is there.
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
  const { repos, connectors, enrollments, profileImports, patch, expectedRevision } = node;
  if (
    Array.isArray(repos) &&
    Array.isArray(profileImports) &&
    (Array.isArray(connectors) || Array.isArray(enrollments))
  ) {
    const hosts = new Set<unknown>();
    if (Array.isArray(connectors)) {
      for (const entry of connectors) {
        if (record(entry) && entry.port === "code-host") hosts.add(entry.connectorInstanceId);
      }
    } else if (Array.isArray(enrollments)) {
      // Compose carries enrollment IDs only. The server checks their registered ports.
      for (const entry of enrollments) {
        if (record(entry)) hosts.add(entry.connectorInstanceId);
      }
    }
    repos.forEach((repo: unknown, i) => {
      if (record(repo) && typeof repo.codeHostInstanceId === "string" && !hosts.has(repo.codeHostInstanceId))
        out.push({
          rule: "configuration-repo-host",
          path: `${path}/repos/${i}/codeHostInstanceId`,
          what: "A repository must name a code host selected in the same configuration",
        });
    });
  }
  if (typeof expectedRevision === "number" && record(patch)) {
    let paths = 0;
    for (const [key, value] of Object.entries(patch)) {
      if (!citedKeys.has(key)) continue;
      // Only open template keys keep braces in the generated catalogue.
      paths += key.includes("{") && record(value) ? Object.keys(value).length : 1;
      if (paths > 1) {
        out.push({
          rule: "settings-grant-path",
          path: `${path}/patch`,
          what: "A settings write may touch at most one path that requires a privileged grant",
        });
        break;
      }
    }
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
