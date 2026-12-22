// Top-level test names in packages/platform-db/tests/postgres.ts and packages/platform-bus/tests/nats.ts.
export const required = [
  "fresh install and reboot through the app and service logins",
  "raw service SQL enforces visibility, write checks and complete references",
  "service admission closes on reconnect and catalog or role drift",
  "resumes a scoped copy and retains the expansion without clearance",
  "each project receives only its own wake on a shared subject",
  "project identities cannot reach system, JetStream, reply, wildcard or undeclared subjects",
  "the wire carries only identifiers and a malformed wake is never handled",
  "a broker that does not confirm the account is refused",
  "a reconnected bus serves only its verified account",
  "work in flight fails when the bus closes",
  "rotation ends the old credentials and cannot be undone by a stale retry",
];

export const unverified = [
  "Feature query rights, transaction binding, pooled scope cleanup and audited admin reads",
  "Evaluation and installation scope, and project provisioning",
  "Live run-token lookup and fencing, checkpoint races and activity crash recovery",
  "Temporal routing, history and delivery in both modes, source binding and ingress replay",
  "Artifact paths, sandbox mounts, runner logins and session visibility",
  "Scoped search and resource leasing, telemetry canaries and secret scanning",
  "Quarantine and rebuild visibility, remediation and restore before admission",
];
