// Linear work-source connector entry point.
// Implements the `ports/work-source` contract using Node built-in modules only.

import type {
  WorkSource,
  WorkSourceCapabilities,
  WorkSourceEffectClass,
  WorkSourceEffectDeclaration,
  WorkSourceHealth,
  WorkSourceObserver,
  WorkSourceResult,
  WorkSourceTier,
} from "@acharapakha/factory-ports/work-source";
import { createLinearClient, executePaginatedRead, type LinearClock } from "./client.ts";
import type { LinearCredential } from "./redactor.ts";
import { isRecord, type LinearTransport, normalizeUuid } from "./transport.ts";

export type { LinearClock } from "./client.ts";
export {
  initialRateLimitState,
  parseRateLimitHeaders,
  type RateLimitState,
  transitionRateLimitState,
} from "./rate-limit.ts";
export { createSecretRedactor, type LinearCredential, type SecretRedactor } from "./redactor.ts";
export {
  type DispatchAttemptOutcome,
  dispatchWith401Policy,
  type GuardedRequestFlags,
  initialTokenState,
  TOKEN_REFRESH_LEAD_MS,
  type TokenFailureKind,
  type TokenState,
  transitionTokenState,
  type Unauthorized401Decision,
} from "./token-state.ts";
export {
  type ClassifyGraphqlResponseOptions,
  classifyGraphqlResponse,
  createFetchLinearTransport,
  LINEAR_GRAPHQL_URL,
  LINEAR_OAUTH_TOKEN_URL,
  type LinearTransport,
  type LinearTransportRequest,
  type LinearTransportResponse,
  type MutationReceiptSpec,
} from "./transport.ts";

export interface LinearWorkSourceCredentials {
  readonly clientId: string;
  readonly getClientSecret: () => Promise<LinearCredential>;
  readonly getWebhookSecret?: () => Promise<LinearCredential>;
}

export interface LinearWorkSourceOptions {
  readonly instanceId: string;
  readonly organizationId: string;
  readonly allowedTeamIds: readonly string[];
  readonly credentials: LinearWorkSourceCredentials;
  readonly clock?: LinearClock;
  readonly timeoutMs?: number;
  readonly observer?: WorkSourceObserver;
  /** Test seam only; production uses hardcoded Linear HTTPS endpoints with redirect="error". */
  readonly transport?: LinearTransport;
}

const CAPABILITIES: WorkSourceCapabilities = {
  port: "work-source",
  connector: "connector-linear",
  webhooks: true,
  polling: true,
  clientSuppliedIds: true,
  perRevisionAuthor: true,
  blockingRelations: true,
  milestones: true,
};

function effectDecl(
  effectClass: WorkSourceEffectClass,
  caller_controlled: readonly string[],
  probe: string,
  tier: WorkSourceTier,
): WorkSourceEffectDeclaration {
  return {
    effectClass,
    reach_floor: "project_inert",
    shipping: false,
    caller_controlled,
    live_facts: ["audience", "integrations", "triggers_executor"],
    triggers_executor: { probe: "team_integrations", on_unknown: "project_active" },
    probe,
    absenceAuthoritativeAfter: "never",
    tier,
  };
}

const EFFECT_DECLARATIONS: readonly WorkSourceEffectDeclaration[] = [
  effectDecl(
    "work_source_create_issue",
    ["title", "description", "labels", "milestone", "priority"],
    "find_issue_by_external_key",
    "T1",
  ),
  effectDecl(
    "work_source_update_issue",
    ["title", "description", "labels", "milestone", "priority"],
    "read_issue_state",
    "T1",
  ),
  effectDecl("work_source_update_status", [], "read_issue_state", "T0"),
  effectDecl("work_source_comment", ["body"], "find_comment_by_marker", "T1"),
  effectDecl("work_source_create_relation", [], "find_blocking_relation", "T1"),
];

const HEALTH_QUERY = `query ConnectorHealth($teamIds: [ID!]!, $after: String) {
  viewer { id app }
  organization { id }
  teams(first: 50, after: $after, filter: { id: { in: $teamIds } }) {
    nodes { id }
    pageInfo { hasNextPage endCursor }
  }
}`;

function requireNonEmpty(value: string, field: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) throw new Error(`linearWorkSource: ${field} must be a non-empty string`);
  return trimmed;
}

function requireUuid(value: string, field: string): string {
  const normalized = normalizeUuid(value.trim());
  if (normalized === null) throw new Error(`linearWorkSource: ${field} must be a valid UUID`);
  return normalized;
}

function validateAllowedTeamIds(teamIds: readonly string[]): readonly string[] {
  if (teamIds.length === 0) throw new Error("linearWorkSource: allowedTeamIds must be non-empty");
  if (teamIds.length > 50) throw new Error("linearWorkSource: allowedTeamIds cannot exceed 50 teams");
  const seen = new Set<string>();
  return teamIds.map((id) => {
    const clean = requireUuid(id, "allowedTeamIds[]");
    if (seen.has(clean)) throw new Error(`linearWorkSource: duplicate teamId "${clean}" in allowedTeamIds`);
    seen.add(clean);
    return clean;
  });
}

function unsupported<T>(capability: string): WorkSourceResult<T> {
  return {
    ok: false,
    error: { kind: "unsupported", capability, reason: `connector-linear does not implement ${capability} yet` },
  };
}

/** Creates a project-scoped Linear `WorkSource` connector instance. */
export function linearWorkSource(options: LinearWorkSourceOptions): Required<Omit<WorkSource, "syncIssueStatus">> {
  const instanceId = requireNonEmpty(options.instanceId, "instanceId");
  const organizationId = requireUuid(options.organizationId, "organizationId");
  const allowedTeamIds = validateAllowedTeamIds(options.allowedTeamIds);
  const clientId = requireNonEmpty(options.credentials.clientId, "credentials.clientId");

  const client = createLinearClient({
    instanceId,
    clientId,
    getClientSecret: options.credentials.getClientSecret,
    ...(options.transport !== undefined ? { transport: options.transport } : {}),
    ...(options.clock !== undefined ? { clock: options.clock } : {}),
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    ...(options.observer !== undefined ? { observer: options.observer } : {}),
  });

  return {
    capabilities: () => CAPABILITIES,
    effectDeclarations: () => EFFECT_DECLARATIONS,

    async health(): Promise<WorkSourceHealth> {
      const result = await executePaginatedRead(client, {
        operation: "health",
        query: HEALTH_QUERY,
        variables: { teamIds: allowedTeamIds },
        extractConnection: (data) => data.teams,
        parseNode: (node) => (isRecord(node) ? (normalizeUuid(node.id) ?? undefined) : undefined),
      });

      if (!result.ok) {
        const detail =
          "reason" in result.error
            ? result.error.reason
            : "message" in result.error
              ? result.error.message
              : result.error.kind;
        return { status: "unavailable", reason: `${result.error.kind}: ${detail}` };
      }

      const { firstPageData: data, nodes: teamIds, rateLimit } = result.value;
      const viewer = isRecord(data.viewer) ? data.viewer : null;
      const organization = isRecord(data.organization) ? data.organization : null;
      const actorId = viewer !== null ? normalizeUuid(viewer.id) : null;
      const workspaceId = organization !== null ? normalizeUuid(organization.id) : null;

      if (viewer === null || actorId === null) {
        return { status: "unavailable", reason: "Linear health query returned invalid viewer identity" };
      }
      if (viewer.app !== true) {
        return { status: "unavailable", reason: "Linear credentials must authenticate as an OAuth2 app actor" };
      }
      if (workspaceId === null || workspaceId !== organizationId) {
        return { status: "unavailable", reason: "Linear workspace organizationId does not match configured scope" };
      }

      const foundTeamIds = new Set<string>(teamIds);
      if (allowedTeamIds.some((id) => !foundTeamIds.has(id))) {
        return { status: "unavailable", reason: "Linear app cannot access all configured allowed teams" };
      }

      return {
        status: "ok",
        workspaceId,
        actorId,
        actorKind: "app",
        ...(rateLimit !== undefined ? { rateLimit } : {}),
      };
    },

    render: () => unsupported("render"),
    liveFacts: async () => unsupported("liveFacts"),
    getIssue: async () => unsupported("getIssue"),
    listIssues: async () => unsupported("listIssues"),
    listQueue: async () => unsupported("listQueue"),
    listWorkflowStates: async () => unsupported("listWorkflowStates"),
    authenticateWebhook: async () => unsupported("authenticateWebhook"),
    resolveWebhookScope: async () => unsupported("resolveWebhookScope"),
    pollChanges: async () => unsupported("pollChanges"),
    createIssue: async () => unsupported("createIssue"),
    updateIssue: async () => unsupported("updateIssue"),
    updateIssueStatus: async () => unsupported("updateIssueStatus"),
    createComment: async () => unsupported("createComment"),
    createBlockingRelation: async () => unsupported("createBlockingRelation"),
    probe: async () => unsupported("probe"),
  };
}
