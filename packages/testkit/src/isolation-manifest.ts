// These are top-level test names in packages/platform-db/tests/postgres.ts.
export const required = [
  "fresh install and reboot through the app and service logins",
  "raw service SQL enforces visibility, write checks and complete references",
  "service admission closes on reconnect and catalog or role drift",
  "resumes a scoped copy and retains the expansion without clearance",
];

export const unverified = [
  "Feature query rights, transaction binding, pooled scope cleanup and audited admin reads",
  "Evaluation and installation scope, and project provisioning",
  "Live run-token lookup and fencing, checkpoint races and activity crash recovery",
  "Temporal routing, history and delivery in both modes, source binding and ingress replay",
  "NATS account isolation and reconnect",
  "Artifact paths, sandbox mounts, runner logins and session visibility",
  "Scoped search and resource leasing, telemetry canaries and secret scanning",
  "Quarantine and rebuild visibility, remediation and restore before admission",
];
