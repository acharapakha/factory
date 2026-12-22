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
import { createLinearClient, type LinearClock } from "./client.ts";
import type { LinearCredential } from "./redactor.ts";
import { isRecord, type LinearTransport } from "./transport.ts";

export type { LinearClock } from "./client.ts";
export {
  initialRateLimitState,
  parseRateLimitHeaders,
  type RateLimitState,
  transitionRateLimitState,
} from "./rate-limit.ts";
export { createSecretRedactor, type LinearCredential, type SecretRedactor } from "./redactor.ts";
export {
  initialTokenState,
  TOKEN_REFRESH_LEAD_MS,
  type TokenFailureKind,
  type TokenState,
  transitionTokenState,
} from "./token-state.ts";
export {
  classifyGraphqlResponse,
  createFetchLinearTransport,
  LINEAR_GRAPHQL_URL,
  LINEAR_OAUTH_TOKEN_URL,
  type LinearTransport,
  type LinearTransportRequest,
  type LinearTransportResponse,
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

const HEALTH_QUERY = `query ConnectorHealth($teamIds: [ID!]!) {
  viewer { id app }
  organization { id }
  teams(first: 50, filter: { id: { in: $teamIds } }) { nodes { id } }
}`;

function requireNonEmpty(value: string, field: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) throw new Error(`linearWorkSource: ${field} must be a non-empty string`);
  return trimmed;
}

function validateAllowedTeamIds(teamIds: readonly string[]): readonly string[] {
  if (teamIds.length === 0) throw new Error("linearWorkSource: allowedTeamIds must be non-empty");
  if (teamIds.length > 50) throw new Error("linearWorkSource: allowedTeamIds cannot exceed 50 teams");
  const seen = new Set<string>();
  return teamIds.map((id) => {
    const clean = requireNonEmpty(id, "allowedTeamIds[]");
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
export function linearWorkSource(options: LinearWorkSourceOptions): WorkSource {
  const instanceId = requireNonEmpty(options.instanceId, "instanceId");
  const organizationId = requireNonEmpty(options.organizationId, "organizationId");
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
      const result = await client.execute({
        operation: "health",
        query: HEALTH_QUERY,
        variables: { teamIds: allowedTeamIds },
        isMutation: false,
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

      const { data, rateLimit } = result.value;
      const viewer = isRecord(data.viewer) ? data.viewer : null;
      const organization = isRecord(data.organization) ? data.organization : null;
      const teams = isRecord(data.teams) && Array.isArray(data.teams.nodes) ? data.teams.nodes : null;

      if (viewer === null || typeof viewer.id !== "string" || viewer.id.length === 0) {
        return { status: "unavailable", reason: "Linear health query returned missing viewer identity" };
      }
      if (viewer.app !== true) {
        return { status: "unavailable", reason: "Linear credentials must authenticate as an OAuth2 app actor" };
      }
      if (organization === null || typeof organization.id !== "string" || organization.id !== organizationId) {
        return { status: "unavailable", reason: "Linear workspace organizationId does not match configured scope" };
      }
      if (teams === null) {
        return { status: "unavailable", reason: "Linear health query returned missing teams list" };
      }

      const foundTeamIds = new Set<string>();
      for (const node of teams) {
        if (isRecord(node) && typeof node.id === "string") foundTeamIds.add(node.id);
      }
      if (allowedTeamIds.some((id) => !foundTeamIds.has(id))) {
        return { status: "unavailable", reason: "Linear app cannot access all configured allowed teams" };
      }

      return {
        status: "ok",
        workspaceId: organization.id,
        actorId: viewer.id,
        actorKind: "app",
        ...(rateLimit !== undefined ? { rateLimit } : {}),
      };
    },

    render: () => unsupported("render"),
    liveFacts: async () => unsupported("liveFacts"),
    getIssue: async () => unsupported("getIssue"),
    listIssues: async () => unsupported("listIssues"),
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
