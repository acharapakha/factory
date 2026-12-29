// Black-box tests for connector-linear transport, OAuth2 single-flight, 401 policy,
// GraphQL partial-error classification, rate-limit guard, capabilities, effectDeclarations,
// health, and zero secret canary leakage. Uses stub transports only, never the network.

import { afterEach, beforeEach, describe, expect, it, jest } from "bun:test";
import { inspect } from "node:util";
import * as connectorModule from "@acharapakha/factory-connectors/linear";
import {
  classifyGraphqlResponse,
  createFetchLinearTransport,
  dispatchWith401Policy,
  initialTokenState,
  LINEAR_GRAPHQL_URL,
  LINEAR_OAUTH_TOKEN_URL,
  type LinearCredential,
  type LinearTransport,
  type LinearTransportRequest,
  type LinearTransportResponse,
  linearWorkSource,
  transitionTokenState,
} from "@acharapakha/factory-connectors/linear";
import {
  WORK_SOURCE_EFFECT_CLASSES,
  type WorkSourceObserver,
  type WorkSourceRequestMetadata,
} from "@acharapakha/factory-ports/work-source";

const CANARY_CLIENT_ID = "linear-app-client-id";
const CANARY_CLIENT_SECRET = "linear-client-secret-canary-9a4e2b8c";
const CANARY_WEBHOOK_SECRET = "linear-webhook-secret-canary-3f7c5a1e";
const CANARY_ACCESS_TOKEN = "linear-access-token-canary-6d2e8f4a";
const ORG_ID = "11111111-1111-4111-8111-111111111111";
const ORG_OTHER_ID = "22222222-2222-4222-8222-222222222222";
const TEAM_A_ID = "33333333-3333-4333-8333-333333333333";
const TEAM_B_ID = "44444444-4444-4444-8444-444444444444";
const ACTOR_ID = "55555555-5555-4555-8555-555555555555";

function makeCredential(text: string): LinearCredential {
  const raw = new TextEncoder().encode(text);
  const customInspect = Symbol.for("nodejs.util.inspect.custom");
  const cred = {
    reveal: (): Uint8Array => Uint8Array.from(raw),
    revealText: (): string => text,
    toString: (): string => "[secret]",
    toJSON: (): string => "[secret]",
    [customInspect]: (): string => "[secret]",
  };
  return cred;
}

function assertNoCanaryLeak(value: unknown, label: string): void {
  const basic = Buffer.from(`${CANARY_CLIENT_ID}:${CANARY_CLIENT_SECRET}`, "utf8").toString("base64");
  const canaries = [
    CANARY_CLIENT_SECRET,
    Buffer.from(CANARY_CLIENT_SECRET, "utf8").toString("base64"),
    Buffer.from(CANARY_CLIENT_SECRET, "utf8").toString("hex"),
    CANARY_WEBHOOK_SECRET,
    CANARY_ACCESS_TOKEN,
    Buffer.from(CANARY_ACCESS_TOKEN, "utf8").toString("base64"),
    basic,
  ];
  const serialized = `${String(value)} ${JSON.stringify(value) ?? ""} ${inspect(value, { depth: 6 })}`;
  for (const canary of canaries) {
    expect(serialized.includes(canary), `${label} leaked secret canary`).toBe(false);
  }
}

function okTokenResponse(accessToken = CANARY_ACCESS_TOKEN, expiresIn = 3600): LinearTransportResponse {
  return {
    status: 200,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      access_token: accessToken,
      token_type: "Bearer",
      expires_in: expiresIn,
    }),
  };
}

function okHealthGraphqlResponse(
  orgId = ORG_ID,
  teamIds: readonly string[] = [TEAM_A_ID, TEAM_B_ID],
  headers: Readonly<Record<string, string>> = {},
  actorId = ACTOR_ID,
): LinearTransportResponse {
  return {
    status: 200,
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({
      data: {
        viewer: { id: actorId, app: true },
        organization: { id: orgId },
        teams: { nodes: teamIds.map((id) => ({ id })), pageInfo: { hasNextPage: false, endCursor: null } },
      },
    }),
  };
}

describe("createFetchLinearTransport", () => {
  // Why: production transport must post only to hardcoded Linear URLs with redirect="error" so credentials cannot be redirected.
  it("posts to fixed Linear URLs with redirect=error and rejects 3xx responses", async () => {
    const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
    const fakeFetch: (...args: Parameters<typeof globalThis.fetch>) => Promise<Response> = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      calls.push({ url, init });
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };

    const transport = createFetchLinearTransport({ fetch: fakeFetch });
    await transport.post({
      target: "oauth_token",
      headers: {},
      body: "grant_type=client_credentials",
      timeoutMs: 5_000,
    });
    await transport.post({ target: "graphql", headers: {}, body: "{}", timeoutMs: 5_000 });

    if (calls.length !== 2) expect.unreachable();
    if (calls[0]?.url !== LINEAR_OAUTH_TOKEN_URL) expect.unreachable();
    if (calls[0]?.init?.redirect !== "error") expect.unreachable();
    if (calls[1]?.url !== LINEAR_GRAPHQL_URL) expect.unreachable();
    if (calls[1]?.init?.redirect !== "error") expect.unreachable();

    const redirectFetch: (...args: Parameters<typeof globalThis.fetch>) => Promise<Response> = async () =>
      new Response("", { status: 302, headers: { location: "https://evil.example/steal" } });
    const redirectTransport = createFetchLinearTransport({ fetch: redirectFetch });
    await expect(
      (() => redirectTransport.post({ target: "graphql", headers: {}, body: "{}", timeoutMs: 5_000 }))(),
    ).rejects.toThrow(/redirect/i);
  });
});

describe("linearWorkSource OAuth2, 401 policy, partial errors, and rate limits", () => {
  // Why: concurrent requests starting unauthenticated must share one single-flight OAuth2 client_credentials exchange.
  it("single-flight OAuth2 exchange mints one token for concurrent calls", async () => {
    let tokenCalls = 0;
    let graphqlCalls = 0;
    let releaseToken: (() => void) | undefined;
    const tokenGate = new Promise<void>((resolve) => {
      releaseToken = resolve;
    });

    const transport: LinearTransport = {
      async post(req: LinearTransportRequest): Promise<LinearTransportResponse> {
        if (req.target === "oauth_token") {
          tokenCalls += 1;
          const expectedBasic = `Basic ${Buffer.from(`${CANARY_CLIENT_ID}:${CANARY_CLIENT_SECRET}`).toString("base64")}`;
          if (req.headers.authorization !== expectedBasic) expect.unreachable();
          if (req.body !== "grant_type=client_credentials&scope=read,write") expect.unreachable();
          await tokenGate;
          return okTokenResponse();
        }
        graphqlCalls += 1;
        expect(req.headers.authorization).toBe(`Bearer ${CANARY_ACCESS_TOKEN}`);
        return okHealthGraphqlResponse(ORG_ID, [TEAM_A_ID]);
      },
    };

    const source = linearWorkSource({
      instanceId: "lin-1",
      organizationId: ORG_ID,
      allowedTeamIds: [TEAM_A_ID],
      credentials: {
        clientId: CANARY_CLIENT_ID,
        getClientSecret: async () => makeCredential(CANARY_CLIENT_SECRET),
      },
      transport,
      clock: () => 1_000_000,
    });

    const p1 = source.health();
    const p2 = source.health();
    const p3 = source.health();

    await Promise.resolve();
    releaseToken?.();

    const results = await Promise.all([p1, p2, p3]);
    if (tokenCalls !== 1) expect.unreachable();
    if (graphqlCalls !== 3) expect.unreachable();
    for (const r of results) if (r.status !== "ok") expect.unreachable();
  });

  // Why: a read receiving 401 must re-mint once and retry; concurrent 401s share one re-mint via generation tracking.
  it("401 replays once on reads and concurrent 401s share a single re-mint", async () => {
    let tokenMints = 0;
    const seenTokens: string[] = [];

    const transport: LinearTransport = {
      async post(req: LinearTransportRequest): Promise<LinearTransportResponse> {
        if (req.target === "oauth_token") {
          tokenMints += 1;
          return okTokenResponse(`${CANARY_ACCESS_TOKEN}-gen-${tokenMints}`);
        }
        const auth = req.headers.authorization ?? "";
        seenTokens.push(auth);
        if (auth.endsWith("-gen-1")) {
          return { status: 401, headers: {}, body: JSON.stringify({ error: "expired" }) };
        }
        return okHealthGraphqlResponse(ORG_ID, [TEAM_A_ID]);
      },
    };

    const source = linearWorkSource({
      instanceId: "lin-1",
      organizationId: ORG_ID,
      allowedTeamIds: [TEAM_A_ID],
      credentials: {
        clientId: CANARY_CLIENT_ID,
        getClientSecret: async () => makeCredential(CANARY_CLIENT_SECRET),
      },
      transport,
      clock: () => 1_700_000_000_000,
    });

    const [r1, r2] = await Promise.all([source.health(), source.health()]);
    if (r1.status !== "ok") expect.unreachable();
    if (r2.status !== "ok") expect.unreachable();
    if (tokenMints !== 2) expect.unreachable();
    if (seenTokens.length !== 4) expect.unreachable();
  });

  // Why: GraphQL HTTP 200 partial errors fail closed and GraphQL RATELIMITED engages the throttle guard.
  it("classifies GraphQL HTTP 200 partial errors, rate limits, and transport faults fail-closed", async () => {
    // Partial data + errors on mutation -> ambiguous_uncertain.
    const issueReceipt = { rootField: "issueCreate", idPath: ["issue", "id"] } as const;
    const partialMut = classifyGraphqlResponse({
      body: JSON.stringify({
        data: { issueCreate: { success: true } },
        errors: [{ message: "secondary field failed" }],
      }),
      operation: "create",
      isMutation: true,
      mutationReceipt: issueReceipt,
    });
    if (partialMut.ok !== false) expect.unreachable();
    if (!partialMut.ok) if (partialMut.error.kind !== "ambiguous_uncertain") expect.unreachable();

    // Partial data + errors on read -> unavailable.
    const partialRead = classifyGraphqlResponse({
      body: JSON.stringify({
        data: { viewer: { id: "a" } },
        errors: [{ message: "secondary field failed" }],
      }),
      operation: "read",
      isMutation: false,
    });
    if (partialRead.ok !== false) expect.unreachable();
    if (!partialRead.ok) if (partialRead.error.kind !== "unavailable") expect.unreachable();

    // Null data + unknown GraphQL error code on mutation -> ambiguous_uncertain.
    const unknownMut = classifyGraphqlResponse({
      body: JSON.stringify({
        data: null,
        errors: [{ message: "mystery failure", extensions: { code: "SOME_NEW_CODE" } }],
      }),
      operation: "create",
      isMutation: true,
      mutationReceipt: issueReceipt,
    });
    if (unknownMut.ok !== false) expect.unreachable();
    if (!unknownMut.ok) if (unknownMut.error.kind !== "ambiguous_uncertain") expect.unreachable();

    // Null data + validation error on mutation -> invalid_input.
    const invalidMut = classifyGraphqlResponse({
      body: JSON.stringify({
        data: null,
        errors: [{ message: "bad input", extensions: { code: "INPUT_ERROR" } }],
      }),
      operation: "create",
      isMutation: true,
      mutationReceipt: issueReceipt,
    });
    if (invalidMut.ok !== false) expect.unreachable();
    if (!invalidMut.ok) if (invalidMut.error.kind !== "invalid_input") expect.unreachable();

    // GraphQL RATELIMITED engages throttle guard so subsequent calls fast-fail without touching transport.
    const now = 2_000_000;
    let nextResponse: LinearTransportResponse | Error = {
      status: 200,
      headers: { "x-ratelimit-requests-reset": String(now + 15_000) },
      body: JSON.stringify({
        data: null,
        errors: [{ message: "rate limited", extensions: { code: "RATELIMITED" } }],
      }),
    };
    const observed: WorkSourceRequestMetadata[] = [];
    const source = linearWorkSource({
      instanceId: "lin-1",
      organizationId: ORG_ID,
      allowedTeamIds: [TEAM_A_ID],
      credentials: {
        clientId: CANARY_CLIENT_ID,
        getClientSecret: async () => makeCredential(CANARY_CLIENT_SECRET),
      },
      transport: {
        async post(req) {
          if (req.target === "oauth_token") return okTokenResponse();
          if (nextResponse instanceof Error) throw nextResponse;
          return nextResponse;
        },
      },
      observer: { onRequest: (m) => observed.push(m) },
      clock: () => now,
    });

    const rl1 = await source.health();
    if (rl1.status !== "unavailable") expect.unreachable();
    if (observed[0]?.errorKind !== "rate_limited") expect.unreachable();

    nextResponse = new Error("transport must not be called while throttled");
    const rl2 = await source.health();
    if (rl2.status !== "unavailable") expect.unreachable();
    if (observed[1]?.errorKind !== "rate_limited") expect.unreachable();
  });
});

describe("linearWorkSource capabilities, effectDeclarations, and health", () => {
  // Why: constructor must fail closed on missing or blank scope/identity configuration.
  it("constructor rejects invalid instanceId, organizationId, allowedTeamIds, or clientId", () => {
    const transport: LinearTransport = {
      async post(): Promise<LinearTransportResponse> {
        return okTokenResponse();
      },
    };
    const base = {
      instanceId: "lin-1",
      organizationId: ORG_ID,
      allowedTeamIds: [TEAM_A_ID],
      credentials: {
        clientId: CANARY_CLIENT_ID,
        getClientSecret: async () => makeCredential(CANARY_CLIENT_SECRET),
      },
      transport,
    };

    expect(() => linearWorkSource({ ...base, instanceId: " " })).toThrow();
    expect(() => linearWorkSource({ ...base, organizationId: "" })).toThrow();
    expect(() => linearWorkSource({ ...base, allowedTeamIds: [] })).toThrow();
    expect(() => linearWorkSource({ ...base, allowedTeamIds: [TEAM_A_ID, TEAM_A_ID] })).toThrow();
    expect(() => linearWorkSource({ ...base, credentials: { ...base.credentials, clientId: "" } })).toThrow();
  });

  // Why: capabilities and effectDeclarations must match the work-source port contract and declare safe floors.
  it("capabilities and effectDeclarations match port contract", () => {
    const transport: LinearTransport = {
      async post(): Promise<LinearTransportResponse> {
        return okTokenResponse();
      },
    };
    const source = linearWorkSource({
      instanceId: "lin-1",
      organizationId: ORG_ID,
      allowedTeamIds: [TEAM_A_ID],
      credentials: {
        clientId: CANARY_CLIENT_ID,
        getClientSecret: async () => makeCredential(CANARY_CLIENT_SECRET),
      },
      transport,
    });

    expect(source.capabilities()).toStrictEqual({
      port: "work-source",
      connector: "connector-linear",
      webhooks: true,
      polling: true,
      clientSuppliedIds: true,
      perRevisionAuthor: true,
      blockingRelations: true,
      milestones: true,
    });

    const declarations = source.effectDeclarations();
    expect(declarations.length).toBe(WORK_SOURCE_EFFECT_CLASSES.length);
    const byClass = new Map(declarations.map((d) => [d.effectClass, d]));

    for (const effectClass of WORK_SOURCE_EFFECT_CLASSES) {
      const decl = byClass.get(effectClass);
      if (!(decl !== undefined)) expect.unreachable(`missing ${effectClass}`);
      if (decl.reach_floor !== "project_inert") expect.unreachable();
      if (decl.shipping !== false) expect.unreachable();
      expect(decl.live_facts).toStrictEqual(["audience", "integrations", "triggers_executor"]);
      expect(decl.triggers_executor).toStrictEqual({ probe: "team_integrations", on_unknown: "project_active" });
      if (decl.absenceAuthoritativeAfter !== "never") expect.unreachable();
      expect(decl.tier).toBe(effectClass === "work_source_update_status" ? "T0" : "T1");
    }

    expect(byClass.get("work_source_create_issue")?.caller_controlled).toStrictEqual([
      "title",
      "description",
      "labels",
      "milestone",
      "priority",
    ]);
    expect(byClass.get("work_source_update_issue")?.caller_controlled).toStrictEqual([
      "title",
      "description",
      "labels",
      "milestone",
      "priority",
    ]);
    expect(byClass.get("work_source_update_status")?.caller_controlled).toStrictEqual([]);
    expect(byClass.get("work_source_comment")?.caller_controlled).toStrictEqual(["body"]);
    expect(byClass.get("work_source_create_relation")?.caller_controlled).toStrictEqual([]);
  });

  // Why: health() must verify OAuth2 token, organization match, app actor, and all allowedTeamIds, reporting rate limits and never leaking secrets.
  it("health succeeds when org, app actor, and allowed teams match; fails closed otherwise without leaks", async () => {
    const observed: WorkSourceRequestMetadata[] = [];
    const observer: WorkSourceObserver = { onRequest: (meta) => observed.push(meta) };

    let nextGraphql: LinearTransportResponse = okHealthGraphqlResponse(ORG_ID, [TEAM_A_ID, TEAM_B_ID], {
      "x-ratelimit-requests-remaining": "1499",
      "x-ratelimit-requests-reset": "1700003600000",
    });
    let tokenFails = false;

    const transport: LinearTransport = {
      async post(req: LinearTransportRequest): Promise<LinearTransportResponse> {
        if (req.target === "oauth_token") {
          if (tokenFails) {
            return {
              status: 401,
              headers: {},
              body: JSON.stringify({
                error: "invalid_client",
                error_description: `bad secret ${CANARY_CLIENT_SECRET}`,
              }),
            };
          }
          return okTokenResponse();
        }
        return nextGraphql;
      },
    };

    const source = linearWorkSource({
      instanceId: "lin-1",
      organizationId: ORG_ID,
      allowedTeamIds: [TEAM_A_ID, TEAM_B_ID],
      credentials: {
        clientId: CANARY_CLIENT_ID,
        getClientSecret: async () => makeCredential(CANARY_CLIENT_SECRET),
        getWebhookSecret: async () => makeCredential(CANARY_WEBHOOK_SECRET),
      },
      transport,
      observer,
      clock: () => 1_700_000_000_000,
    });

    const ok = await source.health();
    expect(ok).toStrictEqual({
      status: "ok",
      workspaceId: ORG_ID,
      actorId: ACTOR_ID,
      actorKind: "app",
      rateLimit: {
        requestsRemaining: 1499,
        requestsResetAtMs: 1_700_003_600_000,
      },
    });
    if (observed.length !== 1) expect.unreachable();
    if (observed[0]?.operation !== "health") expect.unreachable();
    if (observed[0]?.ok !== true) expect.unreachable();
    assertNoCanaryLeak(observed, "observer metadata");

    // Organization mismatch -> unavailable.
    nextGraphql = okHealthGraphqlResponse(ORG_OTHER_ID, [TEAM_A_ID, TEAM_B_ID]);
    const wrongOrg = await source.health();
    if (wrongOrg.status !== "unavailable") expect.unreachable();
    assertNoCanaryLeak(wrongOrg, "wrong org health");

    // Missing allowed team -> unavailable.
    nextGraphql = okHealthGraphqlResponse(ORG_ID, [TEAM_A_ID]);
    const missingTeam = await source.health();
    if (missingTeam.status !== "unavailable") expect.unreachable();
    assertNoCanaryLeak(missingTeam, "missing team health");

    // OAuth failure leaking secret in upstream body -> unavailable, canary redacted.
    const failingSource = linearWorkSource({
      instanceId: "lin-2",
      organizationId: ORG_ID,
      allowedTeamIds: [TEAM_A_ID],
      credentials: {
        clientId: CANARY_CLIENT_ID,
        getClientSecret: async () => makeCredential(CANARY_CLIENT_SECRET),
      },
      transport,
      clock: () => 1_700_000_000_000,
    });
    tokenFails = true;
    const authFail = await failingSource.health();
    if (authFail.status !== "unavailable") expect.unreachable();
    assertNoCanaryLeak(authFail, "oauth fail health");
  });

  // Why: operations belonging to later tickets must fail closed as unsupported rather than returning stubbed success.
  it("not-yet-implemented port operations fail closed as unsupported", async () => {
    const transport: LinearTransport = {
      async post(): Promise<LinearTransportResponse> {
        return okTokenResponse();
      },
    };
    const source = linearWorkSource({
      instanceId: "lin-1",
      organizationId: ORG_ID,
      allowedTeamIds: [TEAM_A_ID],
      credentials: {
        clientId: CANARY_CLIENT_ID,
        getClientSecret: async () => makeCredential(CANARY_CLIENT_SECRET),
      },
      transport,
    });

    const rendered = source.render(
      { effectClass: "work_source_comment", targetRef: "issue-1" },
      { kind: "comment", issueId: "issue-1", body: "hi" },
      { untrusted: false, sensitive: false },
    );
    if (rendered.ok !== false) expect.unreachable();
    if (!rendered.ok) if (rendered.error.kind !== "unsupported") expect.unreachable();

    const live = await source.liveFacts({ kind: "team", teamId: TEAM_A_ID });
    if (live.ok !== false) expect.unreachable();
    if (!live.ok) if (live.error.kind !== "unsupported") expect.unreachable();
  });

  // Why: callback rejection messages and truncated OAuth/GraphQL bodies must never reach health() or errors.
  it("errors and health reasons use fixed texts and refuse responses containing registered credentials", async () => {
    const rawSecret = "super-secret-value-1234567890";
    // 1a: getClientSecret rejects with secret before registration
    const rejectedSource = linearWorkSource({
      instanceId: "lin-f1a",
      organizationId: ORG_ID,
      allowedTeamIds: [TEAM_A_ID],
      credentials: {
        clientId: CANARY_CLIENT_ID,
        getClientSecret: async () => {
          throw new Error(`vault boom: ${rawSecret}`);
        },
      },
      transport: {
        async post() {
          return okTokenResponse();
        },
      },
      clock: () => 1_700_000_000_000,
    });
    const rejHealth = await rejectedSource.health();
    if (rejHealth.status !== "unavailable") expect.unreachable();
    if (rejHealth.status === "unavailable") {
      expect(rejHealth.reason.includes(rawSecret)).toBe(false);
      expect(rejHealth.reason.includes("vault boom")).toBe(false);
    }

    // 1b: OAuth error body with 180 padding chars + 21-char secret
    const secret21 = "ABCDEFGHIJKLMNOPQRSTU";
    const paddedBody = `${"x".repeat(180)}${secret21}`;
    const oauthErrSource = linearWorkSource({
      instanceId: "lin-f1b",
      organizationId: ORG_ID,
      allowedTeamIds: [TEAM_A_ID],
      credentials: {
        clientId: CANARY_CLIENT_ID,
        getClientSecret: async () => makeCredential(secret21),
      },
      transport: {
        async post() {
          return { status: 400, headers: {}, body: paddedBody };
        },
      },
      clock: () => 1_700_000_000_000,
    });
    const oauthHealth = await oauthErrSource.health();
    if (oauthHealth.status !== "unavailable") expect.unreachable();
    if (oauthHealth.status === "unavailable") {
      expect(oauthHealth.reason.includes("ABCDEFGHIJ")).toBe(false);
      expect(oauthHealth.reason.includes("xxxx")).toBe(false);
      expect(oauthHealth.reason.includes("400")).toBe(true);
    }

    // 1c: GraphQL error body message must not appear in classified error reason
    const gqlErr = classifyGraphqlResponse({
      body: JSON.stringify({
        data: null,
        errors: [{ message: "upstream-body-leak-xyz", extensions: { code: "FORBIDDEN" } }],
      }),
      operation: "read",
      isMutation: false,
    });
    if (gqlErr.ok !== false) expect.unreachable();
    if (!gqlErr.ok && "reason" in gqlErr.error) {
      expect(gqlErr.error.reason.includes("upstream-body-leak-xyz")).toBe(false);
    }

    // 1d: Successful health response echoing minted access token as viewer.id is refused
    const echoSource = linearWorkSource({
      instanceId: "lin-f1d",
      organizationId: ORG_ID,
      allowedTeamIds: [TEAM_A_ID],
      credentials: {
        clientId: CANARY_CLIENT_ID,
        getClientSecret: async () => makeCredential(CANARY_CLIENT_SECRET),
      },
      transport: {
        async post(req) {
          if (req.target === "oauth_token") return okTokenResponse(CANARY_ACCESS_TOKEN);
          return {
            status: 200,
            headers: {},
            body: JSON.stringify({
              data: {
                viewer: { id: CANARY_ACCESS_TOKEN, app: true },
                organization: { id: ORG_ID },
                teams: { nodes: [{ id: TEAM_A_ID }], pageInfo: { hasNextPage: false, endCursor: null } },
              },
            }),
          };
        },
      },
      clock: () => 1_700_000_000_000,
    });
    const echoHealth = await echoSource.health();
    if (echoHealth.status !== "unavailable") expect.unreachable();
    assertNoCanaryLeak(echoHealth, "echoed token health");
  });

  // Why: getClientSecret must honor timeoutMs; all joined callers fail retryably and late results are dropped.
  describe("secret acquisition deadline", () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it("getClientSecret timeout fails all joined callers retryably and drops late results", async () => {
      let resolveSecret: ((cred: LinearCredential) => void) | undefined;
      let revealed = false;
      let transportCalls = 0;

      const source = linearWorkSource({
        instanceId: "lin-f2",
        organizationId: ORG_ID,
        allowedTeamIds: [TEAM_A_ID],
        timeoutMs: 25,
        credentials: {
          clientId: CANARY_CLIENT_ID,
          getClientSecret: () =>
            new Promise<LinearCredential>((resolve) => {
              resolveSecret = resolve;
            }),
        },
        transport: {
          async post() {
            transportCalls += 1;
            return okTokenResponse();
          },
        },
        clock: () => 1_700_000_000_000,
      });

      const both = Promise.all([source.health(), source.health()]);
      await Promise.resolve();
      jest.advanceTimersByTime(25);
      const raced = await both;
      if (raced[0].status !== "unavailable") expect.unreachable();
      if (raced[1].status !== "unavailable") expect.unreachable();
      if (raced[0].status === "unavailable") {
        expect(raced[0].reason).toMatch(/^timeout:/);
      }
      if (raced[1].status === "unavailable") {
        expect(raced[1].reason).toMatch(/^timeout:/);
      }

      // Late resolution must be dropped without revealing or calling transport
      resolveSecret?.({
        reveal: () => {
          revealed = true;
          return new Uint8Array();
        },
        revealText: () => {
          revealed = true;
          return CANARY_CLIENT_SECRET;
        },
      });
      await Promise.resolve();
      if (revealed !== false) expect.unreachable();
      if (transportCalls !== 0) expect.unreachable();
    });
  });

  // Why: free GraphQL execution must not be exported; only named operations are exposed.
  it("free GraphQL execution is not exported", () => {
    if ("createLinearClient" in connectorModule !== false) expect.unreachable();
  });

  // Why: malformed errors fields fail closed and mutations are retryable only when every error says so.
  it("malformed errors field fails and mixed mutation errors are ambiguous_uncertain", () => {
    // Object-valued errors alongside data must fail
    const objErrRead = classifyGraphqlResponse({
      body: JSON.stringify({ data: { ok: true }, errors: { message: "bad" } }),
      operation: "read",
      isMutation: false,
    });
    if (objErrRead.ok !== false) expect.unreachable();
    if (!objErrRead.ok) if (objErrRead.error.kind !== "malformed_payload") expect.unreachable();

    const mutReceipt = { rootField: "issueCreate", idPath: ["issue", "id"] } as const;
    const objErrMut = classifyGraphqlResponse({
      body: JSON.stringify({ data: { ok: true }, errors: { message: "bad" } }),
      operation: "mutate",
      isMutation: true,
      mutationReceipt: mutReceipt,
    });
    if (objErrMut.ok !== false) expect.unreachable();
    if (!objErrMut.ok) if (objErrMut.error.kind !== "ambiguous_uncertain") expect.unreachable();

    // Mixed RATELIMITED + unknown error on mutation -> ambiguous_uncertain (not rate_limited)
    const mixedUnknown = classifyGraphqlResponse({
      body: JSON.stringify({
        data: null,
        errors: [
          { message: "slow down", extensions: { code: "RATELIMITED" } },
          { message: "mystery", extensions: { code: "UNKNOWN_CODE" } },
        ],
      }),
      operation: "mutate",
      isMutation: true,
      mutationReceipt: mutReceipt,
    });
    if (mixedUnknown.ok !== false) expect.unreachable();
    if (!mixedUnknown.ok) if (mixedUnknown.error.kind !== "ambiguous_uncertain") expect.unreachable();

    // Mixed RATELIMITED + INPUT_ERROR on mutation -> ambiguous_uncertain
    const mixedKnown = classifyGraphqlResponse({
      body: JSON.stringify({
        data: null,
        errors: [
          { message: "slow down", extensions: { code: "RATELIMITED" } },
          { message: "bad input", extensions: { code: "INPUT_ERROR" } },
        ],
      }),
      operation: "mutate",
      isMutation: true,
      mutationReceipt: mutReceipt,
    });
    if (mixedKnown.ok !== false) expect.unreachable();
    if (!mixedKnown.ok) if (mixedKnown.error.kind !== "ambiguous_uncertain") expect.unreachable();

    // All RATELIMITED on mutation -> rate_limited
    const allRateLimited = classifyGraphqlResponse({
      body: JSON.stringify({
        data: null,
        errors: [
          { message: "slow down 1", extensions: { code: "RATELIMITED" } },
          { message: "slow down 2", extensions: { code: "RATELIMITED" } },
        ],
      }),
      operation: "mutate",
      isMutation: true,
      mutationReceipt: mutReceipt,
    });
    if (allRateLimited.ok !== false) expect.unreachable();
    if (!allRateLimited.ok) if (allRateLimited.error.kind !== "rate_limited") expect.unreachable();
  });

  // Why: failed refresh preserves its failure kind through cooldown, and Retry-After is honored on 429.
  it("failed refresh keeps its kind through cooldown and Retry-After is honored on 429", async () => {
    let now = 1_700_000_000_000;
    let tokenCalls = 0;
    let releaseSecond401: (() => void) | undefined;
    const second401Gate = new Promise<void>((resolve) => {
      releaseSecond401 = resolve;
    });
    let gqlCallCount = 0;
    const observed: WorkSourceRequestMetadata[] = [];

    const source = linearWorkSource({
      instanceId: "lin-f5",
      organizationId: ORG_ID,
      allowedTeamIds: [TEAM_A_ID],
      clock: () => now,
      observer: { onRequest: (m) => observed.push(m) },
      credentials: {
        clientId: CANARY_CLIENT_ID,
        getClientSecret: async () => makeCredential(CANARY_CLIENT_SECRET),
      },
      transport: {
        async post(req) {
          if (req.target === "oauth_token") {
            tokenCalls += 1;
            if (tokenCalls === 1) return okTokenResponse(`${CANARY_ACCESS_TOKEN}-1`);
            return { status: 503, headers: {}, body: "service unavailable" };
          }
          gqlCallCount += 1;
          if (gqlCallCount === 1) {
            return { status: 401, headers: {}, body: "expired" };
          }
          if (gqlCallCount === 2) {
            await second401Gate;
            return { status: 401, headers: {}, body: "expired" };
          }
          return okHealthGraphqlResponse(ORG_ID, [TEAM_A_ID]);
        },
      },
    });

    // Two concurrent reads start with gen 1; first gets 401 -> refresh 503 -> unavailable
    const p1 = source.health();
    const p2 = source.health();
    const r1 = await p1;
    if (r1.status !== "unavailable") expect.unreachable();
    if (r1.status === "unavailable") expect(r1.reason).toMatch(/^unavailable:/);

    // Delayed sibling 401 arrives during cooldown -> must also get unavailable, not unauthenticated
    releaseSecond401?.();
    const r2 = await p2;
    if (r2.status !== "unavailable") expect.unreachable();
    if (r2.status === "unavailable") expect(r2.reason).toMatch(/^unavailable:/);

    // Subsequent caller during cooldown -> must also get unavailable
    const r3 = await source.health();
    if (r3.status !== "unavailable") expect.unreachable();
    if (r3.status === "unavailable") expect(r3.reason).toMatch(/^unavailable:/);

    // Retry-After on 429: must throttle for 60s, not 1s
    let rlDispatches = 0;
    const rlSource = linearWorkSource({
      instanceId: "lin-f5-rl",
      organizationId: ORG_ID,
      allowedTeamIds: [TEAM_A_ID],
      clock: () => now,
      credentials: {
        clientId: CANARY_CLIENT_ID,
        getClientSecret: async () => makeCredential(CANARY_CLIENT_SECRET),
      },
      transport: {
        async post(req) {
          if (req.target === "oauth_token") return okTokenResponse();
          rlDispatches += 1;
          return { status: 429, headers: { "Retry-After": "60" }, body: "too many requests" };
        },
      },
    });
    const first429 = await rlSource.health();
    if (first429.status !== "unavailable") expect.unreachable();
    if (rlDispatches !== 1) expect.unreachable();

    // Advance 2 seconds (past 1s default, still well inside 60s Retry-After)
    now += 2_000;
    const duringRetryAfter = await rlSource.health();
    if (duringRetryAfter.status !== "unavailable") expect.unreachable();
    expect(rlDispatches, "must not dispatch again before Retry-After elapses").toBe(1);
  });

  // Why: health rejects non-UUID ids and drops out-of-range rate-limit numbers so tokens cannot leave health.
  it("health enforces UUID ids and drops out-of-range rate-limit numbers", async () => {
    const observed: WorkSourceRequestMetadata[] = [];
    let viewerId = "not-a-uuid-token-value";
    let rlHeader = "789123456789";

    const source = linearWorkSource({
      instanceId: "lin-fmt",
      organizationId: ORG_ID,
      allowedTeamIds: [TEAM_A_ID],
      credentials: {
        clientId: CANARY_CLIENT_ID,
        getClientSecret: async () => makeCredential(CANARY_CLIENT_SECRET),
      },
      observer: { onRequest: (m) => observed.push(m) },
      transport: {
        async post(req) {
          if (req.target === "oauth_token") return okTokenResponse();
          return okHealthGraphqlResponse(ORG_ID, [TEAM_A_ID], { "x-ratelimit-requests-remaining": rlHeader }, viewerId);
        },
      },
      clock: () => 1_700_000_000_000,
    });

    const badActor = await source.health();
    if (badActor.status !== "unavailable") expect.unreachable();

    viewerId = ACTOR_ID;
    const droppedRl = await source.health();
    if (droppedRl.status !== "ok") expect.unreachable();
    if (droppedRl.status === "ok") {
      if (droppedRl.rateLimit !== undefined) expect.unreachable();
    }
    if (observed[1]?.rateLimit !== undefined) expect.unreachable();

    rlHeader = "42";
    const okRl = await source.health();
    if (okRl.status !== "ok") expect.unreachable();
    if (okRl.status === "ok") {
      if (okRl.rateLimit?.requestsRemaining !== 42) expect.unreachable();
    }
  });

  // Why: client secrets and access tokens shorter than 16 chars or with header-unsafe characters must be refused at acquisition.
  it("refuses short or header-unsafe client secrets and access tokens when obtained", async () => {
    for (const badSecret of ["xyz", "short-15-chars!", "valid-length-with\r\nheader"]) {
      let calls = 0;
      const source = linearWorkSource({
        instanceId: "lin-bad-sec",
        organizationId: ORG_ID,
        allowedTeamIds: [TEAM_A_ID],
        credentials: {
          clientId: CANARY_CLIENT_ID,
          getClientSecret: async () => makeCredential(badSecret),
        },
        transport: {
          async post() {
            calls += 1;
            return okTokenResponse();
          },
        },
        clock: () => 1_700_000_000_000,
      });
      const res = await source.health();
      if (res.status !== "unavailable") expect.unreachable();
      expect(calls, `must refuse bad client secret before HTTP call: ${JSON.stringify(badSecret)}`).toBe(0);
    }

    let gqlCalls = 0;
    const badTokSource = linearWorkSource({
      instanceId: "lin-bad-tok",
      organizationId: ORG_ID,
      allowedTeamIds: [TEAM_A_ID],
      credentials: {
        clientId: CANARY_CLIENT_ID,
        getClientSecret: async () => makeCredential(CANARY_CLIENT_SECRET),
      },
      transport: {
        async post(req) {
          if (req.target === "oauth_token") return okTokenResponse("xyz");
          gqlCalls += 1;
          return okHealthGraphqlResponse(ORG_ID, [TEAM_A_ID]);
        },
      },
      clock: () => 1_700_000_000_000,
    });
    const badTokRes = await badTokSource.health();
    if (badTokRes.status !== "unavailable") expect.unreachable();
    expect(gqlCalls, "must refuse short access token before GraphQL call").toBe(0);
  });

  // Why: a request must retain every credential generation it used (both client secret and bearer token) until it ends.
  it("retains client secret and bearer token across sibling rotation and 401 retry until request ends", async () => {
    // Use UUID-shaped credentials so only request-scoped retention (not format validation) catches them.
    const secret1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const secret2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    const token1 = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    const token2 = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

    // Case A: held response echoes original client secret after sibling rotates secret during 401 refresh.
    let currentSecret = secret1;
    let mints = 0;
    let gqlCall = 0;
    let releaseHeld: (() => void) | undefined;
    const heldGate = new Promise<void>((resolve) => {
      releaseHeld = resolve;
    });

    const sourceA = linearWorkSource({
      instanceId: "lin-rot-a",
      organizationId: ORG_ID,
      allowedTeamIds: [TEAM_A_ID],
      credentials: {
        clientId: CANARY_CLIENT_ID,
        getClientSecret: async () => makeCredential(currentSecret),
      },
      transport: {
        async post(req) {
          if (req.target === "oauth_token") {
            mints += 1;
            return okTokenResponse(mints === 1 ? token1 : token2);
          }
          gqlCall += 1;
          if (gqlCall === 1) {
            await heldGate;
            return okHealthGraphqlResponse(ORG_ID, [TEAM_A_ID], {}, secret1);
          }
          if (gqlCall === 2) {
            currentSecret = secret2;
            return { status: 401, headers: {}, body: "expired" };
          }
          return okHealthGraphqlResponse(ORG_ID, [TEAM_A_ID]);
        },
      },
      clock: () => 1_700_000_000_000,
    });

    const pHeld = sourceA.health();
    const pSibling = sourceA.health();
    const siblingRes = await pSibling;
    if (siblingRes.status !== "ok") expect.unreachable();

    releaseHeld?.();
    const heldRes = await pHeld;
    if (heldRes.status !== "unavailable") expect.unreachable();

    // Case B: retried read returns its original bearer token after 401 refresh.
    let mintsB = 0;
    let gqlB = 0;
    const sourceB = linearWorkSource({
      instanceId: "lin-rot-b",
      organizationId: ORG_ID,
      allowedTeamIds: [TEAM_A_ID],
      credentials: {
        clientId: CANARY_CLIENT_ID,
        getClientSecret: async () => makeCredential(secret1),
      },
      transport: {
        async post(req) {
          if (req.target === "oauth_token") {
            mintsB += 1;
            return okTokenResponse(mintsB === 1 ? token1 : token2);
          }
          gqlB += 1;
          if (gqlB === 1) return { status: 401, headers: {}, body: "expired" };
          return okHealthGraphqlResponse(ORG_ID, [TEAM_A_ID], {}, token1);
        },
      },
      clock: () => 1_700_000_000_000,
    });
    const retriedRes = await sourceB.health();
    if (retriedRes.status !== "unavailable") expect.unreachable();
  });

  // Why: a mutation succeeds only with success=true and a valid UUID id; all other shapes fail or are ambiguous_uncertain.
  it("mutation classification requires success=true and a valid UUID id", () => {
    const receipt = { rootField: "issueCreate", idPath: ["issue", "id"] } as const;
    const failed = classifyGraphqlResponse({
      body: JSON.stringify({ data: { issueCreate: { success: false, issue: null } } }),
      operation: "createIssue",
      isMutation: true,
      mutationReceipt: receipt,
    });
    if (failed.ok !== false) expect.unreachable();
    if (!failed.ok) if (failed.error.kind !== "unavailable") expect.unreachable();

    const missingId = classifyGraphqlResponse({
      body: JSON.stringify({ data: { issueCreate: { success: true, issue: null } } }),
      operation: "createIssue",
      isMutation: true,
      mutationReceipt: receipt,
    });
    if (missingId.ok !== false) expect.unreachable();
    if (!missingId.ok) if (missingId.error.kind !== "ambiguous_uncertain") expect.unreachable();

    const nonUuidId = classifyGraphqlResponse({
      body: JSON.stringify({ data: { issueCreate: { success: true, issue: { id: "not-a-uuid" } } } }),
      operation: "createIssue",
      isMutation: true,
      mutationReceipt: receipt,
    });
    if (nonUuidId.ok !== false) expect.unreachable();
    if (!nonUuidId.ok) if (nonUuidId.error.kind !== "ambiguous_uncertain") expect.unreachable();

    const ok = classifyGraphqlResponse({
      body: JSON.stringify({ data: { issueCreate: { success: true, issue: { id: ACTOR_ID } } } }),
      operation: "createIssue",
      isMutation: true,
      mutationReceipt: receipt,
    });
    if (ok.ok !== true) expect.unreachable();
  });

  // Why: a mutation is confirmed only by its own root field and id path; unrelated UUIDs or other roots must return ambiguous_uncertain.
  it("mutation confirmation rejects unrelated nested UUIDs and wrong root fields", () => {
    const unrelatedTeamUuid = classifyGraphqlResponse({
      body: JSON.stringify({
        data: {
          issueCreate: {
            success: true,
            issue: null,
            team: { id: "bbbbbbaa-1234-4555-b666-777777777777" },
          },
        },
      }),
      operation: "createIssue",
      isMutation: true,
      mutationReceipt: { rootField: "issueCreate", idPath: ["issue", "id"] },
    });
    if (unrelatedTeamUuid.ok !== false) expect.unreachable();
    if (!unrelatedTeamUuid.ok) if (unrelatedTeamUuid.error.kind !== "ambiguous_uncertain") expect.unreachable();

    const wrongRoot = classifyGraphqlResponse({
      body: JSON.stringify({
        data: {
          commentCreate: {
            success: true,
            comment: { id: "bbbbbbaa-1234-4555-b666-777777777777" },
          },
        },
      }),
      operation: "createIssue",
      isMutation: true,
      mutationReceipt: { rootField: "issueCreate", idPath: ["issue", "id"] },
    });
    if (wrongRoot.ok !== false) expect.unreachable();
    if (!wrongRoot.ok) if (wrongRoot.error.kind !== "ambiguous_uncertain") expect.unreachable();

    const matchingRootAndPath = classifyGraphqlResponse({
      body: JSON.stringify({
        data: {
          issueCreate: {
            success: true,
            issue: { id: "bbbbbbaa-1234-4555-b666-777777777777" },
          },
        },
      }),
      operation: "createIssue",
      isMutation: true,
      mutationReceipt: { rootField: "issueCreate", idPath: ["issue", "id"] },
    });
    if (matchingRootAndPath.ok !== true) expect.unreachable();
  });

  // Why: paginated list reads must follow advancing pageInfo cursors to completion and fail closed on stalled cursors or page-limit exhaustion.
  it("health follows teams pageInfo across pages and fails closed on repeating cursor or page bound", async () => {
    // Multi-page: page 1 has TEAM_A_ID, page 2 has TEAM_B_ID.
    const seenAfter: Array<unknown> = [];
    const multiPageSource = linearWorkSource({
      instanceId: "lin-page-ok",
      organizationId: ORG_ID,
      allowedTeamIds: [TEAM_A_ID, TEAM_B_ID],
      credentials: {
        clientId: CANARY_CLIENT_ID,
        getClientSecret: async () => makeCredential(CANARY_CLIENT_SECRET),
      },
      transport: {
        async post(req) {
          if (req.target === "oauth_token") return okTokenResponse();
          const parsed = JSON.parse(req.body) as { variables?: { after?: unknown } };
          const after = parsed.variables?.after;
          seenAfter.push(after);
          if (after === undefined) {
            return {
              status: 200,
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                data: {
                  viewer: { id: ACTOR_ID, app: true },
                  organization: { id: ORG_ID },
                  teams: {
                    nodes: [{ id: TEAM_A_ID }],
                    pageInfo: { hasNextPage: true, endCursor: "cursor-1" },
                  },
                },
              }),
            };
          }
          if (after !== "cursor-1") expect.unreachable();
          return {
            status: 200,
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              data: {
                viewer: { id: ACTOR_ID, app: true },
                organization: { id: ORG_ID },
                teams: {
                  nodes: [{ id: TEAM_B_ID }],
                  pageInfo: { hasNextPage: false, endCursor: "cursor-2" },
                },
              },
            }),
          };
        },
      },
      clock: () => 1_700_000_000_000,
    });

    const ok = await multiPageSource.health();
    if (ok.status !== "ok") expect.unreachable();
    expect(seenAfter).toStrictEqual([undefined, "cursor-1"]);

    // Repeating cursor must fail closed instead of looping.
    let stalledCalls = 0;
    const stalledSource = linearWorkSource({
      instanceId: "lin-page-stall",
      organizationId: ORG_ID,
      allowedTeamIds: [TEAM_A_ID],
      credentials: {
        clientId: CANARY_CLIENT_ID,
        getClientSecret: async () => makeCredential(CANARY_CLIENT_SECRET),
      },
      transport: {
        async post(req) {
          if (req.target === "oauth_token") return okTokenResponse();
          stalledCalls += 1;
          return {
            status: 200,
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              data: {
                viewer: { id: ACTOR_ID, app: true },
                organization: { id: ORG_ID },
                teams: {
                  nodes: [{ id: TEAM_A_ID }],
                  pageInfo: { hasNextPage: true, endCursor: "same-cursor" },
                },
              },
            }),
          };
        },
      },
      clock: () => 1_700_000_000_000,
    });
    const stalled = await stalledSource.health();
    if (stalled.status !== "unavailable") expect.unreachable();
    if (stalledCalls !== 2) expect.unreachable();

    // Reaching page bound with advancing cursors must fail closed, never returning a short list.
    let boundedCalls = 0;
    const boundedSource = linearWorkSource({
      instanceId: "lin-page-bound",
      organizationId: ORG_ID,
      allowedTeamIds: [TEAM_A_ID],
      credentials: {
        clientId: CANARY_CLIENT_ID,
        getClientSecret: async () => makeCredential(CANARY_CLIENT_SECRET),
      },
      transport: {
        async post(req) {
          if (req.target === "oauth_token") return okTokenResponse();
          boundedCalls += 1;
          return {
            status: 200,
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              data: {
                viewer: { id: ACTOR_ID, app: true },
                organization: { id: ORG_ID },
                teams: {
                  nodes: [{ id: TEAM_A_ID }],
                  pageInfo: { hasNextPage: true, endCursor: `cursor-${boundedCalls}` },
                },
              },
            }),
          };
        },
      },
      clock: () => 1_700_000_000_000,
    });
    const bounded = await boundedSource.health();
    if (bounded.status !== "unavailable") expect.unreachable();
    if (!(boundedCalls > 1 && boundedCalls <= 50)) expect.unreachable(`expected bounded pages, got ${boundedCalls}`);
  });

  // Why: UUIDs must be normalized to lowercase on entry (config and responses) so case differences match and duplicates are caught.
  it("UUIDs normalize to lowercase across configuration, duplicate detection, and GraphQL responses", async () => {
    const upperOrg = "AAAAAAAB-1234-4555-B666-777777777777";
    const lowerOrg = upperOrg.toLowerCase();
    const upperTeam = "BBBBBBAC-1234-4555-B666-777777777777";
    const lowerTeam = upperTeam.toLowerCase();
    const upperActor = "CCCCCCAD-1234-4555-B666-777777777777";
    const lowerActor = upperActor.toLowerCase();

    const dummyTransport: LinearTransport = {
      async post() {
        return okTokenResponse();
      },
    };
    // Case-only duplicates and non-UUID config values must be rejected at construction.
    expect(() =>
      linearWorkSource({
        instanceId: "lin-uuid-dup",
        organizationId: upperOrg,
        allowedTeamIds: [upperTeam, lowerTeam],
        credentials: {
          clientId: CANARY_CLIENT_ID,
          getClientSecret: async () => makeCredential(CANARY_CLIENT_SECRET),
        },
        transport: dummyTransport,
      }),
    ).toThrow();
    expect(() =>
      linearWorkSource({
        instanceId: "lin-uuid-bad-org",
        organizationId: "not-a-uuid",
        allowedTeamIds: [lowerTeam],
        credentials: {
          clientId: CANARY_CLIENT_ID,
          getClientSecret: async () => makeCredential(CANARY_CLIENT_SECRET),
        },
        transport: dummyTransport,
      }),
    ).toThrow();

    // Uppercase config matched against lowercase GraphQL answer (and uppercase viewer id normalized).
    let sentTeamIds: unknown;
    const upperConfigSource = linearWorkSource({
      instanceId: "lin-uuid-upper",
      organizationId: upperOrg,
      allowedTeamIds: [upperTeam],
      credentials: {
        clientId: CANARY_CLIENT_ID,
        getClientSecret: async () => makeCredential(CANARY_CLIENT_SECRET),
      },
      transport: {
        async post(req) {
          if (req.target === "oauth_token") return okTokenResponse();
          const parsed = JSON.parse(req.body) as { variables?: { teamIds?: unknown } };
          sentTeamIds = parsed.variables?.teamIds;
          return okHealthGraphqlResponse(lowerOrg, [lowerTeam], {}, upperActor);
        },
      },
      clock: () => 1_700_000_000_000,
    });
    const res1 = await upperConfigSource.health();
    expect(res1).toStrictEqual({
      status: "ok",
      workspaceId: lowerOrg,
      actorId: lowerActor,
      actorKind: "app",
    });
    expect(sentTeamIds).toStrictEqual([lowerTeam]);

    // Lowercase config matched against uppercase GraphQL answer.
    const lowerConfigSource = linearWorkSource({
      instanceId: "lin-uuid-lower",
      organizationId: lowerOrg,
      allowedTeamIds: [lowerTeam],
      credentials: {
        clientId: CANARY_CLIENT_ID,
        getClientSecret: async () => makeCredential(CANARY_CLIENT_SECRET),
      },
      transport: {
        async post(req) {
          if (req.target === "oauth_token") return okTokenResponse();
          return okHealthGraphqlResponse(upperOrg, [upperTeam], {}, upperActor);
        },
      },
      clock: () => 1_700_000_000_000,
    });
    const res2 = await lowerConfigSource.health();
    expect(res2).toStrictEqual({
      status: "ok",
      workspaceId: lowerOrg,
      actorId: lowerActor,
      actorKind: "app",
    });
  });

  // Why: mutating a request's isMutation flag while it is in flight must never cause a write to be dispatched twice on 401.
  it("changing request flags while in flight does not replay a write on 401", async () => {
    let tokenState = initialTokenState();
    const acq = transitionTokenState(tokenState, { type: "acquire", nowMs: 1_000 });
    if (acq.ok !== true) expect.unreachable();
    if (!acq.ok) return;
    tokenState = acq.state;
    const recv = transitionTokenState(tokenState, {
      type: "token_received",
      accessToken: CANARY_ACCESS_TOKEN,
      expiresAtMs: 3_600_000,
      nowMs: 1_000,
    });
    if (recv.ok !== true) expect.unreachable();
    if (!recv.ok) return;
    tokenState = recv.state;

    let dispatches = 0;
    const mutableFlags = { isMutation: true };

    const result = await dispatchWith401Policy<{ readonly status: number }, string>({
      flags: mutableFlags,
      async send() {
        dispatches += 1;
        mutableFlags.isMutation = false;
        return { kind: "response", response: { status: 401 } };
      },
      async on401(_response, isMutation, alreadyRetried) {
        const tr = transitionTokenState(tokenState, {
          type: "unauthorized_401",
          tokenGeneration: 1,
          nowMs: 2_000,
          isMutation,
          alreadyRetried,
        });
        if (tr.ok !== true) expect.unreachable();
        if (!tr.ok) return { retry: false, result: "invalid" };
        tokenState = tr.state;
        if (tr.action.kind === "start_fetch" || tr.action.kind === "retry_with_current") {
          return { retry: true };
        }
        return { retry: false, result: tr.action.kind };
      },
      onResponse() {
        return "unexpected_ok";
      },
    });

    expect(dispatches, "mutation must never be dispatched more than once").toBe(1);
    if (result !== "return_unauthenticated") expect.unreachable();
  });

  // Why: Retry-After on an OAuth sign-in 429 must set the token cooldown so no premature mint occurs.
  it("Retry-After on OAuth 429 sets token cooldown", async () => {
    let now = 1_700_000_000_000;
    let tokenCalls = 0;

    const source = linearWorkSource({
      instanceId: "lin-oauth-ra",
      organizationId: ORG_ID,
      allowedTeamIds: [TEAM_A_ID],
      clock: () => now,
      credentials: {
        clientId: CANARY_CLIENT_ID,
        getClientSecret: async () => makeCredential(CANARY_CLIENT_SECRET),
      },
      transport: {
        async post(req) {
          if (req.target === "oauth_token") {
            tokenCalls += 1;
            if (tokenCalls === 1) {
              return { status: 429, headers: { "Retry-After": "60" }, body: "rate limited" };
            }
            return okTokenResponse();
          }
          return okHealthGraphqlResponse(ORG_ID, [TEAM_A_ID]);
        },
      },
    });

    const first = await source.health();
    if (first.status !== "unavailable") expect.unreachable();
    if (tokenCalls !== 1) expect.unreachable();

    now += 2_000;
    const second = await source.health();
    if (second.status !== "unavailable") expect.unreachable();
    expect(tokenCalls, "must not re-mint before OAuth Retry-After elapses").toBe(1);

    now += 58_000;
    const third = await source.health();
    if (third.status !== "ok") expect.unreachable();
    expect<unknown>(tokenCalls).toBe(2);
  });
});
