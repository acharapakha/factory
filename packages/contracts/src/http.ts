// Fetch transport shared by the generated HTTP operations.
import type { BootstrapProblem } from "../generated/types/bootstrap/BootstrapProblem.ts";
import type { VersionsResponse } from "../generated/types/bootstrap/VersionsResponse.ts";
import { validateVersionsResponse } from "../generated/validators/bootstrap.js";
import { validateId } from "../generated/validators/common.js";
import { decodeProblemCore } from "./problems.ts";
import { checkRules } from "./rules.ts";

export interface ClientOptions {
  readonly baseUrl: string;
  readonly token?: string;
  /** Binds project calls and selects the receipt namespace. Omit for instance polling. */
  readonly projectId?: string;
  readonly signal?: AbortSignal;
  readonly onDeprecation?: (notice: string) => void;
  /** Runs once per call after validation, before the request is sent. A rejection, the call's deadline or its signal stops dispatch. Discovery of versions skips it. */
  readonly beforeSend?: () => Promise<void>;
}

export interface CallOptions {
  readonly signal?: AbortSignal;
  /** Milliseconds for this call. Defaults to 30 seconds per request or two minutes for the entire poll. */
  readonly timeoutMs?: number;
}

export interface ApprovalDecisionOptions extends CallOptions {
  /** Supply both values only when approving a scope that requires step-up. */
  readonly stepUp?: { readonly challengeId: string; readonly proof: string };
}

function deadline(client: AbortSignal | undefined, call: CallOptions, defaultMs: number): AbortSignal {
  const ms = call.timeoutMs ?? defaultMs;
  if (!Number.isInteger(ms) || ms < 1 || ms > 2_147_483_647) throw new RangeError("Invalid timeout");
  const signals = [AbortSignal.timeout(ms)];
  if (client) signals.push(client);
  if (call.signal) signals.push(call.signal);
  return AbortSignal.any(signals);
}

export class ApiError extends Error {
  readonly problem: BootstrapProblem;
  readonly versions: VersionsResponse | undefined;
  constructor(problem: BootstrapProblem, versions?: VersionsResponse) {
    super(problem.title);
    this.name = "ApiError";
    this.problem = problem;
    this.versions = versions;
  }
}

export function segment(value: unknown): string {
  if (!validateId(value)) throw new TypeError("Invalid path parameter");
  return encodeURIComponent(value);
}

function hasNoStore(response: Response): boolean {
  const cacheControl = response.headers.get("Cache-Control");
  // Commas inside quoted directive values do not separate directives.
  return (
    cacheControl
      ?.replace(/"(?:[^"\\]|\\.)*(?:"|\\?$)/g, '""')
      .split(",")
      .some((directive) => directive.trim().toLowerCase() === "no-store") ?? false
  );
}

export function transport({
  baseUrl,
  token,
  projectId,
  signal: clientSignal,
  onDeprecation = console.warn,
  beforeSend,
}: ClientOptions) {
  const base = new URL(baseUrl);
  const localHttp = base.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
  if ((base.protocol !== "https:" && !localHttp) || base.username || base.password || base.search || base.hash)
    throw new TypeError("Invalid API base URL");
  let notified = false;
  function notify(response: Response, secrets: readonly string[]) {
    const date = response.headers.get("Deprecation");
    if (date && !notified) {
      const notice = `Deprecation: ${date}. Sunset: ${response.headers.get("Sunset") ?? "unknown"}`;
      if (secrets.some((secret) => notice.includes(secret))) return;
      notified = true;
      onDeprecation(notice);
    }
  }
  async function request<T>(
    path: string,
    method: string,
    status: number,
    validate: (value: unknown) => value is T,
    call: CallOptions = {},
    matches?: (result: T) => boolean,
    body?: unknown,
    {
      stepUp,
      attachment,
      noStore,
      schemaId,
    }: {
      stepUp?: ApprovalDecisionOptions["stepUp"];
      attachment?: boolean;
      noStore?: boolean;
      schemaId?: string;
    } = {},
  ): Promise<T> {
    const signal = deadline(clientSignal, call, 30_000);
    signal.throwIfAborted();
    const bootstrap = path === "/versions";
    const headers = new Headers({ Accept: "application/json, application/problem+json" });
    if (!bootstrap) {
      if (!token?.trim()) throw new TypeError("Invalid bearer token");
      headers.set("Authorization", `Bearer ${token}`);
    }
    if (body !== undefined) headers.set("Content-Type", "application/json");
    const secrets: string[] = [];
    if (stepUp !== undefined) {
      const { challengeId, proof } = stepUp ?? {};
      if (!validateId(challengeId) || typeof proof !== "string" || !/^[!-~]+$/.test(proof))
        throw new TypeError("Invalid step-up credentials");
      secrets.push(challengeId, proof);
      headers.set("Factory-Challenge-Id", challengeId);
      headers.set("Factory-Step-Up", proof);
    }
    const requestBody = body === undefined ? undefined : JSON.stringify(body);
    if (beforeSend && !bootstrap) {
      const aborted = Promise.withResolvers<never>();
      const abort = () => aborted.reject(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
      try {
        await Promise.race([beforeSend(), aborted.promise]);
      } finally {
        signal.removeEventListener("abort", abort);
      }
      signal.throwIfAborted();
    }
    let response: Response;
    try {
      response = await fetch(base.href.replace(/\/$/, "") + path, {
        method,
        headers,
        redirect: "error",
        credentials: "omit",
        signal,
        ...(noStore ? { cache: "no-store" } : {}),
        ...(requestBody === undefined ? {} : { body: requestBody }),
      });
    } catch (error) {
      if (!stepUp) throw error;
      signal.throwIfAborted();
      throw new Error("Approval request failed");
    }
    const media = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
    const failed = response.status >= 400;
    const invalid = failed ? "Invalid problem response" : "Invalid API response";
    const missingAttachment = attachment && response.headers.get("Content-Disposition") !== "attachment";
    const cacheable = noStore && !hasNoStore(response);
    if (
      failed
        ? media !== "application/problem+json"
        : missingAttachment || cacheable || response.status !== status || media !== "application/json"
    ) {
      void response.body?.cancel().catch(() => undefined);
      throw new Error(invalid);
    }
    let value: unknown;
    try {
      value = await response.json();
    } catch {
      signal.throwIfAborted();
      throw new Error(invalid);
    }
    signal.throwIfAborted();
    if (failed) {
      const problem = decodeProblemCore(value);
      if (!problem || problem.status !== response.status || checkRules(problem).length) throw new Error(invalid);
      notify(response, secrets);
      const negotiate = !bootstrap && (problem.code === "client_too_old" || problem.code === "unsupported_version");
      // Discovery is supplementary. Keep the original upgrade hint if it fails.
      const versions = negotiate
        ? await request("/versions", "GET", 200, validateVersionsResponse, { signal }).catch(() => undefined)
        : undefined;
      // Running out of time here is part of that failure. The caller's own abort still wins.
      if (signal.reason?.name !== "TimeoutError") signal.throwIfAborted();
      // Even a server that echoes a security header must not put it in ApiError.
      if (stepUp) {
        const details = JSON.stringify([problem, versions]);
        if (secrets.some((secret) => details.includes(JSON.stringify(secret).slice(1, -1)))) throw new Error(invalid);
      }
      throw new ApiError(problem, versions);
    }
    const context = {
      ...(projectId && path.startsWith("/v1/projects/") ? { projectId } : {}),
      ...(schemaId === undefined ? {} : { schemaId }),
    };
    if (!validate(value) || checkRules(value, context).length) throw new Error(invalid);
    if (matches && !matches(value)) throw new Error("Invalid response target");
    notify(response, secrets);
    return value;
  }
  return request;
}

/** A cancellable pause between receipt reads. */
export async function poll<T extends { disposition: string }>(
  read: (signal: AbortSignal) => Promise<T>,
  clientSignal: AbortSignal | undefined,
  call: CallOptions = {},
): Promise<T> {
  const signal = deadline(clientSignal, call, 120_000);
  for (;;) {
    signal.throwIfAborted();
    const receipt = await read(signal);
    signal.throwIfAborted();
    if (receipt.disposition !== "accepted") return receipt;
    await new Promise<void>((resolve, reject) => {
      function abort() {
        clearTimeout(timer);
        reject(signal.reason);
      }
      const timer = setTimeout(() => {
        signal.removeEventListener("abort", abort);
        resolve();
      }, 500);
      signal.addEventListener("abort", abort, { once: true });
    });
  }
}
