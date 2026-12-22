// These are top-level test names in packages/platform-db/tests/postgres.ts.
export const required = [
  "fresh install and reboot through the app and service logins",
  "raw service SQL enforces visibility, write checks and complete references",
  "directory access follows live grants, connector bindings and lifecycle",
  "a closing gate stops every transaction that has not entered its callback",
  "a poisoned transaction rolls back and never reaches the next one",
  "no session state outlives its transaction",
  "a privilege or role change that allows a project switch stops the next transaction",
  "a lost commit reply is reported as uncertain",
  "10,000 interleaved transactions leave no scope or foreign row behind",
  "an operator read commits its audit first and stops at a lost grant",
  "service admission closes on reconnect and catalog or role drift",
  "resumes a scoped copy and retains the expansion without clearance",
];

export const unverified = [
  "Feature query rights",
  "Project provisioning",
  "Live run-token lookup and fencing, checkpoint races and activity crash recovery",
  "Temporal routing, history and delivery in both modes, source binding and ingress replay",
  "NATS account isolation and reconnect",
  "Artifact paths, sandbox mounts, runner logins and session visibility",
  "Scoped search and resource leasing, telemetry canaries and secret scanning",
  "Quarantine and rebuild visibility, remediation and restore before admission",
];
