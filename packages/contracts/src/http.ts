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
}

export interface CallOptions {
  readonly signal?: AbortSignal;
  /** Milliseconds for this call. Defaults to 30 seconds per request or two minutes for the entire poll. */
  readonly timeoutMs?: number;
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
}: ClientOptions) {
  const base = new URL(baseUrl);
  const localHttp = base.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
  if ((base.protocol !== "https:" && !localHttp) || base.username || base.password || base.search || base.hash)
    throw new TypeError("Invalid API base URL");
  let notified = false;
  function notify(response: Response) {
    const date = response.headers.get("Deprecation");
    if (date && !notified) {
      notified = true;
      onDeprecation(`Deprecation: ${date}. Sunset: ${response.headers.get("Sunset") ?? "unknown"}`);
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
    noStore = false,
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
    const response = await fetch(base.href.replace(/\/$/, "") + path, {
      method,
      headers,
      redirect: "error",
      credentials: "omit",
      signal,
      ...(noStore ? { cache: "no-store" } : {}),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const media = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
    const failed = response.status >= 400;
    const invalid = failed ? "Invalid problem response" : "Invalid API response";
    if (
      failed
        ? media !== "application/problem+json"
        : response.status !== status || media !== "application/json" || (noStore && !hasNoStore(response))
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
      notify(response);
      const negotiate = !bootstrap && (problem.code === "client_too_old" || problem.code === "unsupported_version");
      // Discovery is supplementary. Keep the original upgrade hint if it fails.
      const versions = negotiate
        ? await request("/versions", "GET", 200, validateVersionsResponse, { signal }).catch(() => undefined)
        : undefined;
      // Running out of time here is part of that failure. The caller's own abort still wins.
      if (signal.reason?.name !== "TimeoutError") signal.throwIfAborted();
      throw new ApiError(problem, versions);
    }
    const context = projectId && path.startsWith("/v1/projects/") ? { projectId } : {};
    if (!validate(value) || checkRules(value, context).length) throw new Error(invalid);
    if (matches && !matches(value)) throw new Error("Invalid response target");
    notify(response);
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
