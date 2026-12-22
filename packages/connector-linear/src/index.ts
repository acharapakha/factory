// Linear work-source connector entry point.
// Implements the `ports/work-source` contract using Node built-in modules only.

import type {
  WorkSource,
  WorkSourceCapabilities,
  WorkSourceEffectDeclaration,
  WorkSourceHealth,
  WorkSourceObserver,
  WorkSourceResult,
} from "@acharapakha/factory-ports/work-source";
import { createLinearClient, type LinearClock } from "./client.ts";
import { createSecretRedactor, type LinearCredential } from "./redactor.ts";
import { isRecord, type LinearTransport } from "./transport.ts";

export {
  createLinearClient,
  type LinearClient,
  type LinearClientOptions,
  type LinearClock,
  type LinearGraphqlRequest,
  type LinearGraphqlSuccess,
} from "./client.ts";
export {
  initialRateLimitState,
  type ParsedRateLimitHeaders,
  parseRateLimitHeaders,
  type RateLimitDecision,
  type RateLimitEvent,
  type RateLimitScope,
  type RateLimitState,
  transitionRateLimitState,
} from "./rate-limit.ts";
export { createSecretRedactor, type LinearCredential, type SecretRedactor } from "./redactor.ts";
export {
  initialTokenState,
  TOKEN_BACKOFF_MAX_MS,
  TOKEN_BACKOFF_MIN_MS,
  TOKEN_NON_RETRYABLE_BACKOFF_MS,
  TOKEN_REFRESH_LEAD_MS,
  type TokenAction,
  type TokenEvent,
  type TokenState,
  type TokenTransitionResult,
  transitionTokenState,
} from "./token-state.ts";
export {
  classifyGraphqlResponse,
  createFetchLinearTransport,
  DEFAULT_TIMEOUT_MS,
  type FetchLinearTransportOptions,
  type GraphqlClassification,
  LINEAR_GRAPHQL_URL,
  LINEAR_OAUTH_TOKEN_URL,
  type LinearEndpointTarget,
  type LinearTransport,
  type LinearTransportRequest,
  type LinearTransportResponse,
} from "./transport.ts";

/** Credentials callbacks supplied by app composition; connector never imports another port. */
export interface LinearWorkSourceCredentials {
  readonly clientId: string;
  readonly getClientSecret: () => Promise<LinearCredential>;
  readonly getWebhookSecret?: () => Promise<LinearCredential>;
}

/** Configuration for a project-bound Linear work-source connector instance. */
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

const EFFECT_DECLARATIONS: readonly WorkSourceEffectDeclaration[] = [
  {
    effectClass: "work_source_create_issue",
    reach_floor: "project_inert",
    shipping: false,
    caller_controlled: ["title", "description", "labels", "milestone", "priority"],
    live_facts: ["audience", "integrations", "triggers_executor"],
    triggers_executor: { probe: "team_integrations", on_unknown: "project_active" },
    probe: "find_issue_by_external_key",
    absenceAuthoritativeAfter: "never",
    tier: "T1",
  },
  {
    effectClass: "work_source_update_issue",
    reach_floor: "project_inert",
    shipping: false,
    caller_controlled: ["title", "description", "labels", "milestone", "priority"],
    live_facts: ["audience", "integrations", "triggers_executor"],
    triggers_executor: { probe: "team_integrations", on_unknown: "project_active" },
    probe: "read_issue_state",
    absenceAuthoritativeAfter: "never",
    tier: "T1",
  },
  {
    effectClass: "work_source_update_status",
    reach_floor: "project_inert",
    shipping: false,
    caller_controlled: [],
    live_facts: ["audience", "integrations", "triggers_executor"],
    triggers_executor: { probe: "team_integrations", on_unknown: "project_active" },
    probe: "read_issue_state",
    absenceAuthoritativeAfter: "never",
    tier: "T0",
  },
  {
    effectClass: "work_source_comment",
    reach_floor: "project_inert",
    shipping: false,
    caller_controlled: ["body"],
    live_facts: ["audience", "integrations", "triggers_executor"],
    triggers_executor: { probe: "team_integrations", on_unknown: "project_active" },
    probe: "find_comment_by_marker",
    absenceAuthoritativeAfter: "never",
    tier: "T1",
  },
  {
    effectClass: "work_source_create_relation",
    reach_floor: "project_inert",
    shipping: false,
    caller_controlled: [],
    live_facts: ["audience", "integrations", "triggers_executor"],
    triggers_executor: { probe: "team_integrations", on_unknown: "project_active" },
    probe: "find_blocking_relation",
    absenceAuthoritativeAfter: "never",
    tier: "T1",
  },
];

const HEALTH_QUERY = `query ConnectorHealth($teamIds: [ID!]!) {
  viewer {
    id
    app
  }
  organization {
    id
  }
  teams(first: 50, filter: { id: { in: $teamIds } }) {
    nodes {
      id
    }
  }
}`;

function requireNonEmpty(value: string, field: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new Error(`linearWorkSource: ${field} must be a non-empty string`);
  }
  return trimmed;
}

function validateAllowedTeamIds(teamIds: readonly string[]): readonly string[] {
  if (teamIds.length === 0) {
    throw new Error("linearWorkSource: allowedTeamIds must be non-empty");
  }
  if (teamIds.length > 50) {
    throw new Error("linearWorkSource: allowedTeamIds cannot exceed 50 teams");
  }
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const id of teamIds) {
    const clean = requireNonEmpty(id, "allowedTeamIds[]");
    if (seen.has(clean)) {
      throw new Error(`linearWorkSource: duplicate teamId "${clean}" in allowedTeamIds`);
    }
    seen.add(clean);
    normalized.push(clean);
  }
  return normalized;
}

function unsupported<T>(capability: string): WorkSourceResult<T> {
  return {
    ok: false,
    error: {
      kind: "unsupported",
      capability,
      reason: `connector-linear does not implement ${capability} yet`,
    },
  };
}

/** Creates a project-scoped Linear `WorkSource` connector instance. */
export function linearWorkSource(options: LinearWorkSourceOptions): WorkSource {
  const instanceId = requireNonEmpty(options.instanceId, "instanceId");
  const organizationId = requireNonEmpty(options.organizationId, "organizationId");
  const allowedTeamIds = validateAllowedTeamIds(options.allowedTeamIds);
  const clientId = requireNonEmpty(options.credentials.clientId, "credentials.clientId");

  const redactor = createSecretRedactor();
  const client = createLinearClient({
    instanceId,
    clientId,
    getClientSecret: options.credentials.getClientSecret,
    redactor,
    ...(options.transport !== undefined ? { transport: options.transport } : {}),
    ...(options.clock !== undefined ? { clock: options.clock } : {}),
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    ...(options.observer !== undefined ? { observer: options.observer } : {}),
  });

  return {
    capabilities(): WorkSourceCapabilities {
      return CAPABILITIES;
    },

    effectDeclarations(): readonly WorkSourceEffectDeclaration[] {
      return EFFECT_DECLARATIONS;
    },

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
        return { status: "unavailable", reason: redactor.redact(`${result.error.kind}: ${detail}`) };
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
        if (isRecord(node) && typeof node.id === "string") {
          foundTeamIds.add(node.id);
        }
      }
      const missingTeams = allowedTeamIds.filter((id) => !foundTeamIds.has(id));
      if (missingTeams.length > 0) {
        return {
          status: "unavailable",
          reason: `Linear app cannot access configured allowed teams: ${missingTeams.join(", ")}`,
        };
      }

      return {
        status: "ok",
        workspaceId: organization.id,
        actorId: viewer.id,
        actorKind: "app",
        ...(rateLimit !== undefined ? { rateLimit } : {}),
      };
    },

    render() {
      return unsupported("render");
    },
    async liveFacts() {
      return unsupported("liveFacts");
    },
    async getIssue() {
      return unsupported("getIssue");
    },
    async listIssues() {
      return unsupported("listIssues");
    },
    async listWorkflowStates() {
      return unsupported("listWorkflowStates");
    },
    async authenticateWebhook() {
      return unsupported("authenticateWebhook");
    },
    async resolveWebhookScope() {
      return unsupported("resolveWebhookScope");
    },
    async pollChanges() {
      return unsupported("pollChanges");
    },
    async createIssue() {
      return unsupported("createIssue");
    },
    async updateIssue() {
      return unsupported("updateIssue");
    },
    async updateIssueStatus() {
      return unsupported("updateIssueStatus");
    },
    async createComment() {
      return unsupported("createComment");
    },
    async createBlockingRelation() {
      return unsupported("createBlockingRelation");
    },
    async probe() {
      return unsupported("probe");
    },
  };
}
