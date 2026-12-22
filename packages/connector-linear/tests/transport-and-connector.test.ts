// Black-box tests for connector-linear transport, OAuth2 single-flight, 401 policy,
// GraphQL partial-error classification, rate-limit guard, capabilities, effectDeclarations,
// health, and zero secret canary leakage. Uses stub transports only, never the network.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { inspect } from "node:util";
import {
  createFetchLinearTransport,
  createLinearClient,
  LINEAR_GRAPHQL_URL,
  LINEAR_OAUTH_TOKEN_URL,
  type LinearCredential,
  type LinearTransport,
  type LinearTransportRequest,
  type LinearTransportResponse,
  linearWorkSource,
} from "@acharapakha/factory-connector-linear";
import {
  WORK_SOURCE_EFFECT_CLASSES,
  type WorkSourceObserver,
  type WorkSourceRequestMetadata,
} from "@acharapakha/factory-ports/work-source";

const CANARY_CLIENT_ID = "linear-app-client-id";
const CANARY_CLIENT_SECRET = "linear-client-secret-canary-9a4e2b8c";
const CANARY_WEBHOOK_SECRET = "linear-webhook-secret-canary-3f7c5a1e";
const CANARY_ACCESS_TOKEN = "linear-access-token-canary-6d2e8f4a";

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
    assert.equal(serialized.includes(canary), false, `${label} leaked secret canary`);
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
  orgId = "org-1",
  teamIds: readonly string[] = ["team-a", "team-b"],
  headers: Readonly<Record<string, string>> = {},
): LinearTransportResponse {
  return {
    status: 200,
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({
      data: {
        viewer: { id: "app-actor-1", app: true },
        organization: { id: orgId },
        teams: { nodes: teamIds.map((id) => ({ id })) },
      },
    }),
  };
}

describe("createFetchLinearTransport", () => {
  // Why: production transport must post only to hardcoded Linear URLs with redirect="error" so credentials cannot be redirected.
  test("posts to fixed Linear URLs with redirect=error and rejects 3xx responses", async () => {
    const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
    const fakeFetch: typeof globalThis.fetch = async (input, init) => {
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

    assert.equal(calls.length, 2);
    assert.equal(calls[0]?.url, LINEAR_OAUTH_TOKEN_URL);
    assert.equal(calls[0]?.init?.redirect, "error");
    assert.equal(calls[1]?.url, LINEAR_GRAPHQL_URL);
    assert.equal(calls[1]?.init?.redirect, "error");

    const redirectFetch: typeof globalThis.fetch = async () =>
      new Response("", { status: 302, headers: { location: "https://evil.example/steal" } });
    const redirectTransport = createFetchLinearTransport({ fetch: redirectFetch });
    await assert.rejects(
      () => redirectTransport.post({ target: "graphql", headers: {}, body: "{}", timeoutMs: 5_000 }),
      /redirect/i,
    );
  });
});

describe("LinearClient OAuth2, 401 policy, partial errors, and rate limits", () => {
  // Why: concurrent requests starting unauthenticated must share one single-flight OAuth2 client_credentials exchange.
  test("single-flight OAuth2 exchange mints one token for concurrent calls", async () => {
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
          assert.equal(req.headers.authorization, expectedBasic);
          assert.equal(req.body, "grant_type=client_credentials&scope=read,write");
          await tokenGate;
          return okTokenResponse();
        }
        graphqlCalls += 1;
        assert.equal(req.headers.authorization, `Bearer ${CANARY_ACCESS_TOKEN}`);
        return {
          status: 200,
          headers: {},
          body: JSON.stringify({ data: { ok: graphqlCalls } }),
        };
      },
    };

    const client = createLinearClient({
      instanceId: "lin-1",
      clientId: CANARY_CLIENT_ID,
      getClientSecret: async () => makeCredential(CANARY_CLIENT_SECRET),
      transport,
      clock: () => 1_000_000,
    });

    const p1 = client.execute({ operation: "read_a", query: "{ viewer { id } }", isMutation: false });
    const p2 = client.execute({ operation: "read_b", query: "{ viewer { id } }", isMutation: false });
    const p3 = client.execute({ operation: "read_c", query: "{ viewer { id } }", isMutation: false });

    // Wait one microtask so all three enter single-flight before releasing.
    await Promise.resolve();
    releaseToken?.();

    const results = await Promise.all([p1, p2, p3]);
    assert.equal(tokenCalls, 1);
    assert.equal(graphqlCalls, 3);
    for (const r of results) assert.equal(r.ok, true);
  });

  // Why: a read receiving 401 must re-mint once and retry; a mutation receiving 401 must NEVER auto-replay.
  test("401 replays once on reads but never auto-replays on mutations", async () => {
    let tokenMints = 0;
    let readDispatches = 0;
    let mutationDispatches = 0;

    const transport: LinearTransport = {
      async post(req: LinearTransportRequest): Promise<LinearTransportResponse> {
        if (req.target === "oauth_token") {
          tokenMints += 1;
          return okTokenResponse(`${CANARY_ACCESS_TOKEN}-${tokenMints}`);
        }
        const parsed = JSON.parse(req.body) as { query: string };
        if (parsed.query.startsWith("mutation")) {
          mutationDispatches += 1;
          return { status: 401, headers: {}, body: JSON.stringify({ error: "expired" }) };
        }
        readDispatches += 1;
        if (readDispatches === 1) {
          return { status: 401, headers: {}, body: JSON.stringify({ error: "expired" }) };
        }
        return { status: 200, headers: {}, body: JSON.stringify({ data: { viewer: { id: "app-1" } } }) };
      },
    };

    const client = createLinearClient({
      instanceId: "lin-1",
      clientId: CANARY_CLIENT_ID,
      getClientSecret: async () => makeCredential(CANARY_CLIENT_SECRET),
      transport,
      clock: () => 1_000_000,
    });

    const readResult = await client.execute({ operation: "read_test", query: "{ viewer { id } }", isMutation: false });
    assert.equal(readResult.ok, true);
    assert.equal(readDispatches, 2);
    assert.equal(tokenMints, 2);

    const mutationResult = await client.execute({
      operation: "mutate_test",
      query: "mutation { issueCreate { success } }",
      isMutation: true,
    });
    assert.equal(mutationResult.ok, false);
    if (!mutationResult.ok) {
      assert.equal(mutationResult.error.kind, "unauthenticated");
      assertNoCanaryLeak(mutationResult.error, "mutation 401 error");
    }
    assert.equal(mutationDispatches, 1);
  });

  // Why: two concurrent reads receiving 401 for the same token generation must trigger only one re-mint.
  test("concurrent 401s on reads share a single re-mint via generation tracking", async () => {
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
        return { status: 200, headers: {}, body: JSON.stringify({ data: { ok: true } }) };
      },
    };

    const client = createLinearClient({
      instanceId: "lin-1",
      clientId: CANARY_CLIENT_ID,
      getClientSecret: async () => makeCredential(CANARY_CLIENT_SECRET),
      transport,
      clock: () => 1_700_000_000_000,
    });

    const [r1, r2] = await Promise.all([
      client.execute({ operation: "read_1", query: "{ viewer { id } }", isMutation: false }),
      client.execute({ operation: "read_2", query: "{ viewer { id } }", isMutation: false }),
    ]);

    assert.equal(r1.ok, true);
    assert.equal(r2.ok, true);
    assert.equal(tokenMints, 2);
    assert.equal(seenTokens.length, 4);
  });

  // Why: GraphQL HTTP 200 partial errors must fail closed (ambiguous_uncertain on mutations, unavailable on reads).
  test("classifies GraphQL HTTP 200 partial errors, rate limits, and mutation transport faults fail-closed", async () => {
    let nextResponse: LinearTransportResponse | Error = okHealthGraphqlResponse();
    const transport: LinearTransport = {
      async post(req: LinearTransportRequest): Promise<LinearTransportResponse> {
        if (req.target === "oauth_token") return okTokenResponse();
        if (nextResponse instanceof Error) throw nextResponse;
        return nextResponse;
      },
    };

    const now = 2_000_000;
    const client = createLinearClient({
      instanceId: "lin-1",
      clientId: CANARY_CLIENT_ID,
      getClientSecret: async () => makeCredential(CANARY_CLIENT_SECRET),
      transport,
      clock: () => now,
    });

    // Partial data + errors on mutation -> ambiguous_uncertain.
    nextResponse = {
      status: 200,
      headers: {},
      body: JSON.stringify({
        data: { issueCreate: { success: true } },
        errors: [{ message: "secondary field failed" }],
      }),
    };
    const partialMut = await client.execute({ operation: "create", query: "mutation { x }", isMutation: true });
    assert.equal(partialMut.ok, false);
    if (!partialMut.ok) assert.equal(partialMut.error.kind, "ambiguous_uncertain");

    // Partial data + errors on read -> unavailable (never ok).
    const partialRead = await client.execute({ operation: "read", query: "{ x }", isMutation: false });
    assert.equal(partialRead.ok, false);
    if (!partialRead.ok) assert.equal(partialRead.error.kind, "unavailable");

    // Null data + unknown GraphQL error code on mutation -> ambiguous_uncertain.
    nextResponse = {
      status: 200,
      headers: {},
      body: JSON.stringify({
        data: null,
        errors: [{ message: "mystery failure", extensions: { code: "SOME_NEW_CODE" } }],
      }),
    };
    const unknownMut = await client.execute({ operation: "create", query: "mutation { x }", isMutation: true });
    assert.equal(unknownMut.ok, false);
    if (!unknownMut.ok) assert.equal(unknownMut.error.kind, "ambiguous_uncertain");

    // Null data + validation error on mutation -> invalid_input.
    nextResponse = {
      status: 200,
      headers: {},
      body: JSON.stringify({
        data: null,
        errors: [{ message: "bad input", extensions: { code: "INPUT_ERROR" } }],
      }),
    };
    const invalidMut = await client.execute({ operation: "create", query: "mutation { x }", isMutation: true });
    assert.equal(invalidMut.ok, false);
    if (!invalidMut.ok) assert.equal(invalidMut.error.kind, "invalid_input");

    // HTTP 502 on mutation -> ambiguous_uncertain.
    nextResponse = { status: 502, headers: {}, body: "bad gateway" };
    const http5xxMut = await client.execute({ operation: "create", query: "mutation { x }", isMutation: true });
    assert.equal(http5xxMut.ok, false);
    if (!http5xxMut.ok) assert.equal(http5xxMut.error.kind, "ambiguous_uncertain");

    // Network error containing a secret canary on mutation -> ambiguous_uncertain with canary redacted.
    nextResponse = new Error(`socket failed with Bearer ${CANARY_ACCESS_TOKEN}`);
    const netErrMut = await client.execute({ operation: "create", query: "mutation { x }", isMutation: true });
    assert.equal(netErrMut.ok, false);
    if (!netErrMut.ok) {
      assert.equal(netErrMut.error.kind, "ambiguous_uncertain");
      assertNoCanaryLeak(netErrMut.error, "network error");
    }

    // GraphQL RATELIMITED -> rate_limited and engages throttle guard for subsequent calls.
    nextResponse = {
      status: 200,
      headers: { "x-ratelimit-requests-reset": String(now + 15_000) },
      body: JSON.stringify({
        data: null,
        errors: [{ message: "rate limited", extensions: { code: "RATELIMITED" } }],
      }),
    };
    const rl1 = await client.execute({ operation: "read", query: "{ x }", isMutation: false });
    assert.equal(rl1.ok, false);
    if (!rl1.ok) assert.equal(rl1.error.kind, "rate_limited");

    // Subsequent call while throttled fast-fails without touching transport.
    nextResponse = new Error("transport must not be called while throttled");
    const rl2 = await client.execute({ operation: "read", query: "{ x }", isMutation: false });
    assert.equal(rl2.ok, false);
    if (!rl2.ok) {
      assert.equal(rl2.error.kind, "rate_limited");
      if (rl2.error.kind === "rate_limited") {
        assert.equal(rl2.error.retryAfterMs, 15_000);
      }
    }
  });
});

describe("linearWorkSource capabilities, effectDeclarations, and health", () => {
  // Why: constructor must fail closed on missing or blank scope/identity configuration.
  test("constructor rejects invalid instanceId, organizationId, allowedTeamIds, or clientId", () => {
    const transport: LinearTransport = {
      async post(): Promise<LinearTransportResponse> {
        return okTokenResponse();
      },
    };
    const base = {
      instanceId: "lin-1",
      organizationId: "org-1",
      allowedTeamIds: ["team-a"],
      credentials: {
        clientId: CANARY_CLIENT_ID,
        getClientSecret: async () => makeCredential(CANARY_CLIENT_SECRET),
      },
      transport,
    };

    assert.throws(() => linearWorkSource({ ...base, instanceId: " " }));
    assert.throws(() => linearWorkSource({ ...base, organizationId: "" }));
    assert.throws(() => linearWorkSource({ ...base, allowedTeamIds: [] }));
    assert.throws(() => linearWorkSource({ ...base, allowedTeamIds: ["team-a", "team-a"] }));
    assert.throws(() => linearWorkSource({ ...base, credentials: { ...base.credentials, clientId: "" } }));
  });

  // Why: capabilities and effectDeclarations must match the work-source port contract and declare safe floors.
  test("capabilities and effectDeclarations match port contract", () => {
    const transport: LinearTransport = {
      async post(): Promise<LinearTransportResponse> {
        return okTokenResponse();
      },
    };
    const source = linearWorkSource({
      instanceId: "lin-1",
      organizationId: "org-1",
      allowedTeamIds: ["team-a"],
      credentials: {
        clientId: CANARY_CLIENT_ID,
        getClientSecret: async () => makeCredential(CANARY_CLIENT_SECRET),
      },
      transport,
    });

    assert.deepEqual(source.capabilities(), {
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
    assert.equal(declarations.length, WORK_SOURCE_EFFECT_CLASSES.length);
    const byClass = new Map(declarations.map((d) => [d.effectClass, d]));

    for (const effectClass of WORK_SOURCE_EFFECT_CLASSES) {
      const decl = byClass.get(effectClass);
      assert.ok(decl !== undefined, `missing ${effectClass}`);
      assert.equal(decl.reach_floor, "project_inert");
      assert.equal(decl.shipping, false);
      assert.deepEqual(decl.live_facts, ["audience", "integrations", "triggers_executor"]);
      assert.deepEqual(decl.triggers_executor, { probe: "team_integrations", on_unknown: "project_active" });
      assert.equal(decl.absenceAuthoritativeAfter, "never");
      assert.equal(decl.tier, effectClass === "work_source_update_status" ? "T0" : "T1");
    }

    assert.deepEqual(byClass.get("work_source_create_issue")?.caller_controlled, [
      "title",
      "description",
      "labels",
      "milestone",
      "priority",
    ]);
    assert.deepEqual(byClass.get("work_source_update_issue")?.caller_controlled, [
      "title",
      "description",
      "labels",
      "milestone",
      "priority",
    ]);
    assert.deepEqual(byClass.get("work_source_update_status")?.caller_controlled, []);
    assert.deepEqual(byClass.get("work_source_comment")?.caller_controlled, ["body"]);
    assert.deepEqual(byClass.get("work_source_create_relation")?.caller_controlled, []);
  });

  // Why: health() must verify OAuth2 token, organization match, app actor, and all allowedTeamIds, reporting rate limits and never leaking secrets.
  test("health succeeds when org, app actor, and allowed teams match; fails closed otherwise without leaks", async () => {
    const observed: WorkSourceRequestMetadata[] = [];
    const observer: WorkSourceObserver = { onRequest: (meta) => observed.push(meta) };

    let nextGraphql: LinearTransportResponse = okHealthGraphqlResponse("org-1", ["team-a", "team-b"], {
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
      organizationId: "org-1",
      allowedTeamIds: ["team-a", "team-b"],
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
    assert.deepEqual(ok, {
      status: "ok",
      workspaceId: "org-1",
      actorId: "app-actor-1",
      actorKind: "app",
      rateLimit: {
        requestsRemaining: 1499,
        requestsResetAtMs: 1_700_003_600_000,
      },
    });
    assert.equal(observed.length, 1);
    assert.equal(observed[0]?.operation, "health");
    assert.equal(observed[0]?.ok, true);
    assertNoCanaryLeak(observed, "observer metadata");

    // Organization mismatch -> unavailable.
    nextGraphql = okHealthGraphqlResponse("org-other", ["team-a", "team-b"]);
    const wrongOrg = await source.health();
    assert.equal(wrongOrg.status, "unavailable");
    assertNoCanaryLeak(wrongOrg, "wrong org health");

    // Missing allowed team -> unavailable.
    nextGraphql = okHealthGraphqlResponse("org-1", ["team-a"]);
    const missingTeam = await source.health();
    assert.equal(missingTeam.status, "unavailable");
    assertNoCanaryLeak(missingTeam, "missing team health");

    // OAuth failure leaking secret in upstream body -> unavailable, canary redacted.
    const failingSource = linearWorkSource({
      instanceId: "lin-2",
      organizationId: "org-1",
      allowedTeamIds: ["team-a"],
      credentials: {
        clientId: CANARY_CLIENT_ID,
        getClientSecret: async () => makeCredential(CANARY_CLIENT_SECRET),
      },
      transport,
      clock: () => 1_700_000_000_000,
    });
    tokenFails = true;
    const authFail = await failingSource.health();
    assert.equal(authFail.status, "unavailable");
    assertNoCanaryLeak(authFail, "oauth fail health");
  });

  // Why: operations belonging to later tickets must fail closed as unsupported rather than returning stubbed success.
  test("not-yet-implemented port operations fail closed as unsupported", async () => {
    const transport: LinearTransport = {
      async post(): Promise<LinearTransportResponse> {
        return okTokenResponse();
      },
    };
    const source = linearWorkSource({
      instanceId: "lin-1",
      organizationId: "org-1",
      allowedTeamIds: ["team-a"],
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
    assert.equal(rendered.ok, false);
    if (!rendered.ok) assert.equal(rendered.error.kind, "unsupported");

    const live = await source.liveFacts({ kind: "team", teamId: "team-a" });
    assert.equal(live.ok, false);
    if (!live.ok) assert.equal(live.error.kind, "unsupported");
  });
});
