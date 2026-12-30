import type { ChangedFile } from "./critical.ts";
import { isWorkflow, workflowOf } from "./workflows.ts";

/**
 * A default of its own: a change to what decides who may approve which change. It can be taken back, so it is no
 * one-way door. To drop the rule, delete this file and its entry in the list of rules.
 */
export const MODE_GUARD_REASON =
  "It changes the rules that decide which changes need you. It can be taken back, but until then those rules could let anything through.";

/** What exists only to work the mark out, to pass it on, to refuse by it or to read the switches. Any change counts. */
const GUARDED = [
  "packages/domain/work/src/change-size.ts",
  "packages/contracts/src/policy/paths.ts",
  "packages/contracts/schemas/security/SubmitApprovalDecision.schema.yaml",
  "packages/features/human-desk/src/approval-record.ts",
  "packages/domain/policy/machines/approval.machine.json",
  "packages/domain/policy/src/machines/approval.generated.ts",
  "packages/domain/policy/src/approval.ts",
  "packages/domain/policy/src/publication.ts",
  "packages/domain/policy/src/compile.ts",
  "packages/domain/policy/src/critical.ts",
  "packages/domain/policy/src/machine.ts",
  "packages/domain/policy/src/mode-guard.ts",
  "packages/domain/policy/src/workflows.ts",
  "packages/domain/decisions/src/assess-gate.ts",
  "packages/features/pipeline/src/activities/change.ts",
  "packages/features/ship/src/activities/bind.ts",
  "packages/features/ship/src/activities/mark.ts",
  "packages/features/session/src/activities/host/change-checks.ts",
  "packages/platform-db/src/repositories/reads.ts",
  "packages/platform-db/src/statements/remarks.ts",
  "packages/platform-db/src/statements/ship.ts",
  "packages/features/broker/src/activities/ticket-named.ts",
  "packages/features/broker/src/activities/published.ts",
  "packages/features/human-desk/src/api/card.ts",
  "packages/features/human-desk/src/api/mark.ts",
  "packages/features/human-desk/src/api/who-approves.ts",
  "packages/features/projects/src/switches.ts",
  "packages/connectors/github/src/changed-files.ts",
  "packages/platform-db/src/statements/project-active.ts",
  "apps/api/src/bindings/chat-login.ts",
  "apps/api/src/bindings/program-reach.ts",
  "apps/api/src/bindings/readiness.ts",
  "apps/api/src/bindings/switches.ts",
  "apps/worker/src/bindings/critical.ts",
  "apps/cli/src/critical.ts",
  "scripts/critical-changes.ts",
  "scripts/ci-jobs.ts",
];
/**
 * Larger files that also do other things, and the names in them by which they decide or pass a decision on. A change
 * counts when it touches a piece of code with such a name, or adds one. Other work on these files doesn't ask.
 */
const WATCHED = new Map([
  [
    "packages/features/human-desk/src/api/approvals.ts",
    [
      "approvalCode",
      "approveWithoutOwner",
      "criticalPaths",
      "isOwner",
      "isProjectActive",
      "methodOf",
      "openToRead",
      "ownerScope",
      "programMay",
      "programDecision",
      "mayApprove",
      "programOffer",
      "publication-rule",
      "checked",
      "programMayWithdraw",
      "readsFor",
      "roleOf",
      "roleOfCaller",
    ],
  ],
  [
    "packages/features/human-desk/src/activities/approval.ts",
    [
      "answerFromReview",
      "approveByReview",
      "answerAutomatically",
      "approveByPublicationRule",
      "publicationApprovalHolds",
      "tryPublication",
      "ownerInput",
      "reviewApproval",
      "reviewMay",
      "tryReview",
    ],
  ],
  ["packages/features/human-desk/src/api/index.ts", ["publicationApprovalHolds", "reviewApprovalHolds", "reviewMay"]],
  ["packages/domain/decisions/src/bind-facts.ts", ["review", "reviewReasons"]],
  ["packages/domain/runs/src/next-profile.ts", ["soleProviderForReview"]],
  ["packages/platform-db/src/statements/runs.ts", ["attemptRows", "decodeAttempt", "itemAttempts", "itemAttemptUsage"]],
  ["packages/platform-db/src/directory.ts", ["active"]],
  [
    "packages/platform-db/src/repositories/approvals.ts",
    [
      "approveAs",
      "approveByReview",
      "approveByPublicationRule",
      "publicationSteps",
      "publication-rule",
      "itemEnded",
      "via",
      "onBehalfOf",
      "rules",
      "approveWithoutOwner",
      "chatOf",
      "mayApprove",
      "nothingCritical",
      "review",
      "ownerInput",
      "projectActive",
    ],
  ],
  ["packages/platform-db/src/repositories/projects.ts", ["projectActive"]],
  ["packages/platform-db/src/statements/assemblies.ts", ["insertSummary", "lastReviews", "selectedRun", "summary"]],
  ["packages/platform-db/src/repositories/assemblies.ts", ["checks", "insertChangeSummary"]],
  ["packages/features/session/src/activities/journal.ts", ["readSummary"]],
  ["packages/features/session/src/activities/assembly.ts", ["big", "focus"]],
  ["packages/platform-db/src/repositories/activity.ts", ["actsFor", "chatOf", "grantee", "isOwner", "sponsor"]],
  ["packages/features/broker/src/activities/authority.ts", ["approverConfigured", "approverEligible"]],
  ["packages/features/broker/src/activities/dispatch.ts", ["approval_not_usable", "approverEligible"]],
  ["packages/features/intake/src/api/index.ts", ["description", "objective"]],
  ["packages/features/ship/src/activities/assess.ts", ["mark", "markEvidence", "markOf"]],
  [
    "packages/features/ship/src/activities/store.ts",
    [
      "critical",
      "ownerInput",
      "review",
      "reviewer",
      "openQuestions",
      "sentBack",
      "takenBack",
      "ticketNamed",
      "privatePaths",
      "privateText",
    ],
  ],
  ["packages/features/session/src/activities/host/finish.ts", ["checks", "runChangeChecks"]],
  ["packages/features/session/src/activities/host/push.ts", ["leadsToOne", "protectedPaths", "unnamed", "unsafeLink"]],
  [
    "packages/features/projects/src/api/index.ts",
    ["approvalCode", "criticalPathsOf", "passthrough", "passthroughOf", "reviewApproval", "reviewApprovalOf"],
  ],
  [
    "packages/features/projects/src/api/change.ts",
    [
      "bindings",
      "chain",
      "distinct_provider_from",
      "generatedModel",
      "generatedReviewer",
      "lead",
      "profiles",
      "validator",
    ],
  ],
  ["apps/cli/src/terminal-commands.ts", ["checked", "criticalRefusal", "refusal"]],
  ["apps/api/src/bindings/approvals.ts", ["approvalCode", "criticalPaths", "owner", "passthrough", "ready"]],
  ["apps/api/src/bindings/commands.ts", ["isChat", "openForOwnerOrChat"]],
  ["apps/api/src/bindings/http.ts", ["mayCall"]],
  [
    "apps/api/src/bindings/items.ts",
    [
      "approvalCode",
      "approving",
      "chatReach",
      "criticalPaths",
      "owner",
      "passthrough",
      "programReach",
      "ready",
      "served",
    ],
  ],
  [
    "apps/api/src/bindings/serve.ts",
    ["approvalCode", "approvalNeedsCode", "criticalPaths", "criticalPathsNow", "passthrough", "programsMayApprove"],
  ],
  [
    "apps/worker/src/bindings/shipping.ts",
    [
      "big",
      "isBigChange",
      "approverEligible",
      "approverStillCounts",
      "checks",
      "critical",
      "criticalFacts",
      "criticalPaths",
      "home",
      "objective",
      "ownerInput",
      "passthrough",
      "programAllowed",
      "programApprovalHolds",
      "publicationApprovalHolds",
      "byReview",
      "reviewApprovalHolds",
      "reviewApproval",
    ],
  ],
  ["apps/worker/src/bindings/activities.ts", ["approvalDeps", "reviewApproval", "privateText"]],
  ["apps/worker/src/bindings/service.ts", ["criticalPaths", "passthrough", "reviewApproval"]],
  [
    "apps/worker/src/bindings/worker.ts",
    ["criticalPaths", "passthrough", "programsMayApprove", "reviewApproval", "reviewMayApprove"],
  ],
  [
    "deploy/local/launch.ts",
    [
      "FACTORY_BOOT_ID",
      "FACTORY_READINESS_FILE",
      "reviewApproval",
      "approvalCode",
      "compatible",
      "passthrough",
      "publish",
      "ready",
      "served",
      "severalPassthrough",
    ],
  ],
  // The validator supplies the review that can count towards approval.
  ["packages/features/projects/src/models.ts", ["ROLES", "bindings", "modelProfiles", "provider"]],
  ["deploy/local/models.ts", ["kept", "modelProfiles", "modelsOf"]],
  // Decides which project joins the running ones.
  [
    "deploy/local/addition-effects.ts",
    [
      "admit",
      "checkFile",
      "claims",
      "compatible",
      "confirmed",
      "idle",
      "sameBuild",
      "served",
      "severalPassthrough",
      "unchanged",
      "unused",
    ],
  ],
  [
    "deploy/local/projects.ts",
    [
      ...["approvalCode", "checkFile", "criticalPaths", "launch", "parseProjectFileWithLaunch"],
      ...["passthrough", "reviewApproval"],
    ],
  ],
  [
    "deploy/local/factory.ts",
    [
      ...[
        "FACTORY_APPROVAL_CODE",
        "FACTORY_CRITICAL_PATHS",
        "FACTORY_PASSTHROUGH",
        "FACTORY_PROJECTS",
        "FACTORY_REVIEW_APPROVAL",
      ],
      ...[
        "approvalCode",
        "criticalPaths",
        "criticalPathsOf",
        "passthrough",
        "passthroughOf",
        "reviewApproval",
        "reviewApprovalOf",
      ],
    ],
  ],
]);
/** Whether the text of this file says if a decision in it changed. */
export const decidesWithin = (path: string): boolean => WATCHED.has(path);

/** Strings are matched first, so that a sign in one starts no comment. */
const NOTES = /"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`|\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
/** Not a comment, and no sentence for a reader: what a message says decides nothing. */
const codeOf = (part: string) => (part.startsWith("/") ? " " : /^["'].* /.test(part) ? '""' : part);
/** These declarations decide what counts even in parts of their bodies that do not repeat their names. */
const WHOLE = new Set([
  "attemptRows",
  "decodeAttempt",
  "itemAttempts",
  "itemAttemptUsage",
  "insertSummary",
  "lastReviews",
  "selectedRun",
  "soleProviderForReview",
  "summary",
]);
/** The pieces of code that have the name, without layout, in a fixed order. */
function piecesWith(name: string, text = ""): string {
  const code = text.replace(NOTES, codeOf).replace(/\s+/g, " ");
  const named = new RegExp(`\\b${name}\\b`);
  const pieces = code.split(WHOLE.has(name) ? /\bexport / : /[;,{}]/).map((piece) => piece.trim());
  return JSON.stringify(pieces.filter((piece) => named.test(piece)).sort());
}
const decisionsTouched = ({ path, before, after }: ChangedFile) =>
  (WATCHED.get(path) ?? [])
    .filter((name) => piecesWith(name, before) !== piecesWith(name, after))
    .map((name) => `${path}: ${name}`);

const GATE = "ci-ok";
/** The job on which a merge waits, by its ID or its shown name, and what the workflow sets for its steps. */
function gate(text: string | undefined): string | undefined {
  const { shared, jobs = {} } = workflowOf(text ?? "") ?? {};
  const own = Object.entries(jobs).filter(([id, { name }]) => id === GATE || name === GATE);
  return own.length > 0 ? JSON.stringify([shared?.env, shared?.defaults, own]) : undefined;
}

export function modeGuard(files: readonly ChangedFile[], matching: (globs: readonly string[]) => string[]): string[] {
  const gates = files.filter(({ path, before, after }) => isWorkflow(path) && gate(before) !== gate(after));
  return [
    ...matching(GUARDED),
    ...files.flatMap(decisionsTouched),
    ...gates.map(({ path }) => `${path}: the job ${GATE}`),
  ];
}
