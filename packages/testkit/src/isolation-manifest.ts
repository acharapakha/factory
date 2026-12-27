// Top-level test names in the isolation reporter invocation in packages/platform-db/tests/postgres.sh.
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
  "command receipts and dispatch are atomic and scoped to the principal",
  "interrupted activity writes leave neither partial rows nor feed gaps",
  "artifact metadata, provenance parents and immutable delivery survive retries",
  "each content guard independently rejects its counterexample",
  "every content kind rejects stronger replay metadata",
  "bound activity writes commit and roll back with facts and close before publication",
  "project feed, label checks and protected reads follow repository rights",
  "each project receives only its own wake on a shared subject",
  "project identities cannot reach system, JetStream, reply, wildcard or undeclared subjects",
  "the wire carries only identifiers and a malformed wake is never handled",
  "a broker that does not confirm the account is refused",
  "a reconnected bus serves only its verified account",
  "work in flight fails when the bus closes",
  "rotation ends the old credentials and cannot be undone by a stale retry",
  "Jaeger receives each runner turn with its project and run and no private content",
  "machine revisions and pointers commit together and policy stays project scoped",
  "machine pointer guards reject invalid raw revisions",
  "citation guards bind authority, evidence and replay independently",
  "item facts rebuild the route, lineage and edge counts within each project",
  "item writers serialize revisions and reject wait cycles",
  "owner citations require the authenticated channel and list only local rows",
  "runtime releases pin manifests and stage runtimes, refuse revoked releases and block change while items are open",
  "a project is set up by the operator alone and opens for its services only when it is active",
  "capacity slots serialize polls and withdrawals, preserve host affinity and require the original fence",
];

export const unverified = [
  "Feature query rights",
  "Live run-token lookup and fencing, checkpoint races and activity crash recovery",
  "Temporal routing, history and delivery in both modes, source binding and ingress replay",
  "Sandbox mounts, runner logins and session visibility",
  "Scoped search and resource leasing, secret scanning",
  "Quarantine and rebuild visibility, remediation and restore before admission",
];

required.push(
  "approval waiters and successors stay with one item and project",
  "one owner session may spend a matching approval proof once before expiry",
  "approval storage locks in one order and lets one of two racing decisions win",
  "reads inside an effect transaction and in one snapshot see one state",
  "step-up survives restart and refuses a regressing database clock",
  "step-up conformance: PostgreSQL",
  "approval reservations serialize per step and settle only on definite results",
  "relay skips locks, polls missed wakes and fences expired claims",
  "relay isolates dead contracts and requires evidence before retrying",
  "relay recovers consumer results and commits receipts with delivery",
);

// Promote the session cases together so a partial run cannot certify this group.
required.push(
  "assemblies pin run identity, launch content and per-head change summaries",
  "both token callers lose the binding on a fence bump or expiry",
  "one reservation wins and native adoption and cleanup preserve its number",
  "a sealed checkpoint survives attempt replacement without a second launch",
  "checkpoint replay, publication and delivery acknowledgement are atomic",
  "run facts follow the machine and compare the prior state before assembly",
  "a concurrent fence bump admits no partial or late checkpoint",
  "a repeated turn write after a lost commit reply finds the first one",
  "an abandoned turn gives its mail back to the next one and ends its staged rows",
  "a run transition is decided on the locked state, repeats by request and inherits raised labels",
);
const sessionProof = unverified.indexOf(
  "Live run-token lookup and fencing, checkpoint races and activity crash recovery",
);
if (sessionProof >= 0) unverified.splice(sessionProof, 1);
