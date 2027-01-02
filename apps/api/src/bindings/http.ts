import { hash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer, STATUS_CODES } from "node:http";
import {
  type BootstrapProblem,
  type ClientPrincipal,
  HTTP_STATUS,
  problemType,
  type TicketText,
  type VersionsResponse,
  validateClientPrincipal,
  validateId,
} from "@acharapakha/factory-contracts";
import { type HttpOperation, operations } from "@acharapakha/factory-contracts/operations";
import { TAKEOVER_GRANT } from "@acharapakha/factory-contracts/words";
import { type GatewayOptions, scanJson } from "@acharapakha/factory-features/gateway/api";
import type { ClientAuth } from "@acharapakha/factory-ports/client-auth";
import { capabilityBindings, type VisibleProjects } from "./capabilities.ts";
import { isChat, isMcp, mayCall, mayTakeOver } from "./chat-login.ts";
import { type HttpRequest, readInput, readStepUp, type StepUp } from "./http-input.ts";
import { isLocalCall } from "./local-call.ts";

/** Called only after target authorization, before the first effect. The bearer stays in this binding. */
export type CheckCommand = () => Promise<void>;
export type Handler = (
  principal: ClientPrincipal,
  input: unknown,
  params: Readonly<Record<string, string>>,
  stepUp?: StepUp,
  check?: CheckCommand,
  cleanResult?: (value: unknown, background?: boolean) => Promise<boolean>,
  checkLogin?: CheckCommand,
) => unknown;
export type Binding = readonly [operationId: string, handler: Handler];

export class JsonWithHeaders {
  readonly body: unknown;
  readonly headers: Readonly<Record<string, string>>;
  constructor(body: unknown, headers: Readonly<Record<string, string>>) {
    this.body = body;
    this.headers = headers;
  }
}

type BindClientAuth = (credential: string, signal: AbortSignal) => ClientAuth<ClientPrincipal>;
type LoginFailure = "unauthenticated" | "login_unavailable";
const titles = {
  unauthenticated: "Unauthenticated",
  login_unavailable: "The caller's login could not be checked, it may still be valid.",
  invalid_request: "Invalid request",
  quarantined: "Remove credentials, key-like examples and repeated encoding. Try again with plain text.",
  scan_timeout: "The secret scan timed out. Try again.",
  access_denied: "Access denied",
  approval_code_required: "An approval code is required for this project.",
  client_too_old: "Client too old",
  unsupported_version: "Unsupported version",
  IDEMPOTENCY_CONFLICT: "The command ID was already used with other input",
  stale_revision: "The target has changed",
  unroutable: "This project is inactive and cannot start tickets.",
  cursor_expired: "The cursor has expired",
  POLICY_STORE_UNAVAILABLE: "The service could not read or save its records",
};
type ProblemCode = keyof typeof titles;

/** Thrown by a handler to answer with one of the operation's declared problems. */
export class OperationProblem extends Error {
  readonly code: ProblemCode;
  readonly publicTitle: string | undefined;
  constructor(code: ProblemCode, publicTitle?: string) {
    super(code);
    this.name = "OperationProblem";
    this.code = code;
    this.publicTitle = publicTitle;
  }
}

function problemBody(reason: ProblemCode): BootstrapProblem {
  const code = reason === "approval_code_required" ? "access_denied" : reason;
  return {
    type: problemType(code),
    title: titles[reason],
    status: HTTP_STATUS[code],
    code,
    retryable: code === "scan_timeout" || code === "login_unavailable" || code === "POLICY_STORE_UNAVAILABLE",
    correlationId: randomUUID(),
    ...(code === "client_too_old"
      ? { minimumSupportedMajor: 1, currentMajor: 1, upgradeHint: "Use a client that supports API major 1." }
      : {}),
  };
}

function problem(request: HttpRequest, response: HttpResponse, code: ProblemCode, publicTitle?: string) {
  const body = problemBody(code);
  if (publicTitle) body.title = publicTitle;
  response.setHeader("Cache-Control", "no-store");
  response
    .writeHead(body.status, { "content-type": "application/problem+json", connection: "close" })
    .end(JSON.stringify(body), () => request.destroy());
}

async function login(
  request: HttpRequest,
  bind: BindClientAuth | undefined,
  timeout: number,
): Promise<ClientPrincipal | LoginFailure> {
  const headers = request.headersDistinct.authorization;
  const credential = headers?.length === 1 ? /^Bearer ([^\s,]+)$/i.exec(headers[0] ?? "")?.[1] : undefined;
  if (!bind || !credential) return "unauthenticated";

  const controller = new AbortController();
  const expired = Promise.withResolvers<"login_unavailable">();
  const timer = setTimeout(() => {
    expired.resolve("login_unavailable");
    controller.abort();
  }, timeout);
  try {
    const result = await Promise.race([bind(credential, controller.signal).authenticate(), expired.promise]);
    if (result === "login_unavailable") return result;
    // Only the store's own "unauthenticated" says the login is bad; any other failure says nothing about it.
    if (result.ok !== true) return result.error === "unauthenticated" ? "unauthenticated" : "login_unavailable";
    if (!validateClientPrincipal(result.value)) return "unauthenticated";
    const principal = structuredClone(result.value);
    if (!validateClientPrincipal(principal)) return "unauthenticated";
    // The credential must not travel on inside an identity, not even as a part of one.
    const { actor } = principal;
    const identities = [
      principal.principalScopeId,
      principal.sessionId,
      principal.accountId,
      principal.clientId,
      actor.instanceId,
      actor.actorId,
      actor.onBehalfOf,
      actor.via,
    ];
    if (identities.some((id) => id?.includes(credential))) return "unauthenticated";
    return principal;
  } catch {
    return "login_unavailable";
  } finally {
    clearTimeout(timer);
  }
}

function versionProblem(path: string): ProblemCode | undefined {
  const major = /^\/v(0|[1-9]\d*)(?:\/|$)/.exec(path)?.[1];
  if (major === "0") return "client_too_old";
  if (major !== "1") return "unsupported_version";
}

function decodePath(path: string): string[] | undefined {
  if (!path.startsWith("/")) return;
  try {
    const segments = path.slice(1).split("/").map(decodeURIComponent);
    if (segments.every((part) => part && part !== "." && part !== ".." && !part.includes("/"))) return segments;
  } catch {
    return;
  }
}

function segmentMatcher<Route extends { readonly method: string; readonly path: string }>(routes: readonly Route[]) {
  const patterns = routes
    .map((route) => ({
      route,
      segments: route.path
        .slice(1)
        .split("/")
        .map((part) => (part.startsWith("{") ? null : part)),
    }))
    .sort((a, b) => {
      if (a.segments.length !== b.segments.length) return a.segments.length - b.segments.length;
      for (const [index, part] of a.segments.entries()) {
        const order = Number(part === null) - Number(b.segments[index] === null);
        if (order !== 0) return order;
      }
      return 0;
    });
  return (method: string, segments: readonly string[]): Route | undefined =>
    patterns.find(
      (pattern) =>
        pattern.route.method === method &&
        pattern.segments.length === segments.length &&
        pattern.segments.every((part, index) => part === null || part === segments[index]),
    )?.route;
}

export function createRouteMatcher<Route extends { readonly method: string; readonly path: string }>(
  routes: readonly Route[],
) {
  const match = segmentMatcher(routes);
  return (method: string, path: string): Route | undefined => {
    const segments = decodePath(path);
    if (segments) return match(method, segments);
  };
}

function register(bindings: readonly Binding[], visibleProjects: VisibleProjects) {
  const byId = new Map<string, HttpOperation>(operations.map((operation) => [operation.operationId, operation]));
  const families = new Set<string>();
  const versions = (): VersionsResponse => ({
    bootstrap: 1,
    families: Array.from(families)
      .sort()
      .map((family) => ({ family, majors: [1], current: 1, deprecated: [] })),
  });
  const registered = new Set(["GetVersions"]);
  const routes = new Set<string>();
  const inventory: HttpOperation[] = operations.filter(({ operationId }) => operationId === "GetVersions");
  const protectedRoutes = [...capabilityBindings(visibleProjects, versions, inventory), ...bindings].map(
    ([name, handler]) => {
      if (registered.has(name)) throw new Error("Duplicate HTTP operation");
      const operation = byId.get(name);
      if (!operation || typeof handler !== "function") throw new Error("Unknown or invalid HTTP operation");
      const path = operation.path.split("/");
      const route = [operation.method, ...path.map((part) => (part.startsWith("{") ? "{}" : part))].join("/");
      if (routes.has(route)) throw new Error("Duplicate HTTP route");
      routes.add(route);
      registered.add(name);
      inventory.push(operation);
      families.add(operation.scope === "instance" ? "instance" : "public");
      const parameters = path
        .slice(1)
        .flatMap((part, index) => (part.startsWith("{") ? [{ name: part.slice(1, -1), index }] : []));
      return { ...operation, handler, parameters };
    },
  );
  return { versions, match: segmentMatcher(protectedRoutes) };
}

function sendJson(response: HttpResponse, status: number, value: unknown, attachment = false) {
  const body = JSON.stringify(value);
  response
    .writeHead(status, {
      "content-type": "application/json",
      ...(attachment && { "content-disposition": "attachment" }),
    })
    .end(body);
}

interface HttpResponse {
  destroyed: boolean;
  headersSent: boolean;
  setHeader(name: string, value: string): void;
  writeHead(status: number, headers: Record<string, string>): { end(body: string, done?: () => void): void };
  writeContinue(): void;
  destroy(): void;
  once(event: "close", listener: () => void): void;
  off(event: "close", listener: () => void): void;
}

// The rule set is pinned when the API opens its scanner. A new handler starts with an empty cache.
function projectListChecks(checks: Pick<GatewayOptions, "scanner" | "protectedValues" | "timeouts">) {
  type Scanner = typeof checks.scanner;
  type Result = Extract<Awaited<ReturnType<Scanner["scan"]>>, { ok: true }>;
  const known = new Map<string, Result>();
  const scanner: Scanner = {
    async scan(bytes, signal) {
      signal?.throwIfAborted();
      const key = hash("sha256", bytes);
      const cached = known.get(key);
      if (cached) {
        known.delete(key);
        known.set(key, cached);
        return cached;
      }
      const result = await checks.scanner.scan(bytes, signal);
      if (result.ok && !signal?.aborted) {
        // Only the presence of a finding matters to scanJson.
        known.set(key, { ok: true, value: result.value.slice(0, 1) });
        if (known.size > 1024) {
          const oldest = known.keys().next();
          if (!oldest.done) known.delete(oldest.value);
        }
      }
      return result;
    },
  };
  return { ...checks, scanner };
}

export function httpHandler(
  {
    loginTimeout = 1_000,
    bodyTimeout = 5_000,
    clientAuth,
    visibleProjects = () => [],
    archived,
    checks,
  }: {
    readonly loginTimeout?: number;
    readonly bodyTimeout?: number;
    readonly clientAuth?: BindClientAuth;
    readonly visibleProjects?: VisibleProjects;
    readonly archived?: ReadonlySet<string>;
    readonly checks?: Pick<GatewayOptions, "scanner" | "protectedValues" | "timeouts">;
  },
  bindings: readonly Binding[],
) {
  const { match, versions } = register(bindings, visibleProjects);
  const listChecks = checks && projectListChecks(checks);
  async function dispatch(request: HttpRequest, response: HttpResponse) {
    if (!isLocalCall(request)) return problem(request, response, "invalid_request");
    const url = request.url ?? "";
    const separator = url.indexOf("?");
    const path = separator < 0 ? url : url.slice(0, separator);
    const query = separator < 0 ? undefined : url.slice(separator + 1);
    if (request.method === "GET" && path === "/versions") {
      const { expect, "transfer-encoding": transferEncoding, "content-length": length } = request.headers;
      if (
        query !== undefined ||
        expect !== undefined ||
        transferEncoding !== undefined ||
        !/^0*$/.test(length ?? "") ||
        !readStepUp(request, "GetVersions")
      ) {
        return problem(request, response, "invalid_request");
      }
      return sendJson(response, 200, versions());
    }

    const principal = await login(request, clientAuth, loginTimeout);
    if (response.destroyed) return;
    if (typeof principal === "string") {
      const segments = principal === "unauthenticated" ? decodePath(path) : undefined;
      const takeover = segments && match(request.method ?? "", segments)?.operationId === "TakeOverWork";
      return problem(request, response, principal, takeover ? TAKEOVER_GRANT : undefined);
    }
    const unsupported = versionProblem(path);
    if (unsupported) return problem(request, response, unsupported);

    const segments = decodePath(path);
    if (!segments) return problem(request, response, "invalid_request");
    const route = match(request.method ?? "", segments);
    if (!route || !mayCall(principal, route.operationId)) {
      return problem(
        request,
        response,
        "access_denied",
        route?.operationId === "TakeOverWork" ? TAKEOVER_GRANT : undefined,
      );
    }
    if (isMcp(principal) || route.operationId === "GetRunActions" || route.operationId === "OpenRunFolder") {
      const peer = request.socket.remoteAddress?.replace(/^::ffff:/, "");
      if (peer !== "127.0.0.1" && peer !== "::1") return problem(request, response, "access_denied");
    }
    if ("noStore" in route && route.noStore) response.setHeader("Cache-Control", "no-store");
    const params = Object.fromEntries(route.parameters.map(({ name, index }) => [name, segments[index] ?? ""]));
    if (!Object.values(params).every(validateId)) return problem(request, response, "invalid_request");

    // Intake checks owner access and replays existing receipts before refusing new starts as unroutable.
    if (
      route.scope === "project" &&
      route.method !== "GET" &&
      route.operationId !== "SubmitIntake" &&
      archived?.has(params.projectId ?? "")
    )
      return problem(request, response, "access_denied");
    const security = readStepUp(request, route.operationId);
    if (!security) return problem(request, response, "invalid_request");
    const input = await readInput(route, params, query, request, response, bodyTimeout, security.stepUp);
    if (response.destroyed) return;
    if (!input) return problem(request, response, "invalid_request");
    const scan = async (value: unknown, background = false) => {
      const policy = route.operationId === "ListInstanceProjects" ? listChecks : checks;
      if (!policy || (response.destroyed && !background)) return "scan_timeout";
      const token = request.headers.authorization?.slice("Bearer ".length);
      if (!token) throw new OperationProblem("unauthenticated");
      if (background) return scanJson(value, policy, { token });
      const controller = new AbortController();
      const abort = () => controller.abort();
      response.once("close", abort);
      try {
        return await scanJson(value, policy, { token, signal: controller.signal });
      } finally {
        response.off("close", abort);
      }
    };
    const check: CheckCommand = async () => {
      if (!checks && route.operationId !== "AskTicket") return;
      const result = await scan({ params, command: input.value });
      if (result !== "clean") throw new OperationProblem(result);
    };
    const cleanResult = async (value: unknown, background = false) => {
      const result = await scan(value, background || route.operationId === "AskTicket");
      if (route.operationId === "GetRunCommand" && result !== "clean" && result !== "quarantined")
        throw new OperationProblem("POLICY_STORE_UNAVAILABLE");
      if (route.operationId === "SubmitDirection" && result !== "clean" && result !== "quarantined")
        throw new OperationProblem(result);
      return result === "clean";
    };
    // The owner may have revoked this login since the request began.
    const checkLogin: CheckCommand = async () => {
      const again = await login(request, clientAuth, loginTimeout);
      if (typeof again === "string") throw new OperationProblem(again);
      if (mayTakeOver(principal) && (again.sessionId !== principal.sessionId || again.origin !== principal.origin))
        throw new OperationProblem("unauthenticated");
    };
    const researchRead = route.operationId === "GetResult" || route.operationId === "GetResearchResult";
    const scansResult =
      route.operationId === "ListInstanceProjects" ||
      route.operationId === "ChangeProject" ||
      route.operationId === "SwitchProjectPlace" ||
      route.operationId === "AskTicket" ||
      route.operationId === "GetRunCommand" ||
      researchRead ||
      route.operationId === "GetWorkStatus" ||
      route.operationId === "GetWorkReason" ||
      route.operationId === "GetWorkReview" ||
      route.operationId === "GetWorkReviewHistory" ||
      route.operationId === "TakeOverWork" ||
      route.operationId === "ListWork" ||
      route.operationId === "ListWorkWithTicketUrls" ||
      route.operationId === "SubmitDirection" ||
      route.operationId === "ListSuggestions" ||
      route.operationId === "ListSuggestionWork" ||
      route.operationId === "AnswerSuggestion";
    const result: unknown = scansResult
      ? await route.handler(principal, input.value, params, undefined, check, cleanResult, checkLogin)
      : checks && (route.input?.kind === "command" || route.input?.kind === "json")
        ? await route.handler(principal, input.value, params, security.stepUp, check, undefined, checkLogin)
        : route.operationId === "SubmitIntake" || route.operationId === "RequestProject"
          ? await route.handler(principal, input.value, params, undefined, check, undefined, checkLogin)
          : security.stepUp
            ? await route.handler(principal, input.value, params, security.stepUp)
            : await route.handler(principal, input.value, params);
    if (result === undefined) return problem(request, response, "access_denied");
    const privateText =
      route.operationId === "GetTicketChat" ||
      route.operationId === "GetWriterTalk" ||
      route.operationId === "GetWriterConversation" ||
      route.operationId === "GetRunOutput" ||
      route.operationId === "GetWorkPath" ||
      route.operationId === "ListHandoffs";
    if (privateText && !(await cleanResult(result))) return problem(request, response, "POLICY_STORE_UNAVAILABLE");
    // Tracker text can hold a pasted credential. The owner can read it there, but a chat passes on what it reads.
    let answer: unknown = result;
    if (route.operationId === "GetTicket" && (isChat(principal) || isMcp(principal))) {
      const scanned = await scan(result);
      if (scanned === "quarantined")
        answer = { ...(result as TicketText), answer: { variant: "refusal", reason: scanned } } satisfies TicketText;
      else if (scanned !== "clean") throw new OperationProblem("POLICY_STORE_UNAVAILABLE");
    }
    if (
      privateText ||
      researchRead ||
      route.operationId === "GetTicket" ||
      route.operationId === "ListInstanceProjects"
    )
      response.setHeader("cache-control", "no-store");
    if (
      isMcp(principal) &&
      [
        "GetTicketQueue",
        "ListWork",
        "ListWorkWithTicketUrls",
        "GetWorkReview",
        "GetWorkProgress",
        "GetProjectCapabilities",
      ].includes(route.operationId) &&
      !(await cleanResult(answer))
    )
      throw new OperationProblem("POLICY_STORE_UNAVAILABLE");
    if (answer instanceof JsonWithHeaders) {
      for (const [name, value] of Object.entries(answer.headers)) response.setHeader(name, value);
      answer = answer.body;
    }
    // The contract asks for this header, so that no browser shows evidence as a page.
    sendJson(response, route.status, answer, route.operationId === "GetEntryEvidence");
  }

  return function handle(request: HttpRequest, response: HttpResponse) {
    request.on("error", () => response.destroy());
    return dispatch(request, response).catch((error: unknown) => {
      if (error instanceof OperationProblem && !response.headersSent)
        problem(request, response, error.code, error.publicTitle);
      else response.destroy();
    });
  };
}

export async function startHttp(
  {
    host,
    port,
    headersTimeout = 5000,
    ...options
  }: Parameters<typeof httpHandler>[0] & {
    readonly host: string;
    readonly port: number;
    readonly headersTimeout?: number;
  },
  bindings: readonly Binding[],
) {
  const handle = httpHandler(options, bindings);
  const { clientAuth, loginTimeout = 1000 } = options;
  const server = createServer({
    headersTimeout,
    requestTimeout: 10_000,
    connectionsCheckingInterval: Math.min(headersTimeout, 1000),
  });

  server.on("request", handle);
  server.on("checkContinue", handle);
  server.on("checkExpectation", handle);
  // Node delivers CONNECT separately from ordinary HTTP requests.
  server.on("connect", async (request, socket) => {
    socket.on("error", () => request.destroy());
    const principal = await login(request, clientAuth, loginTimeout);
    if (socket.destroyed) return;
    const code = typeof principal === "string" ? principal : (versionProblem(request.url ?? "") ?? "access_denied");
    const problem = problemBody(code);
    const body = JSON.stringify(problem);
    socket.end(
      `HTTP/1.1 ${problem.status} ${STATUS_CODES[problem.status]}\r\nContent-Type: application/problem+json\r\nConnection: close\r\nContent-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`,
      () => request.destroy(),
    );
  });

  server.listen({ host, port });
  await once(server, "listening");
  return server;
}
