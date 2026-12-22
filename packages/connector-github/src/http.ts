import type { CodeHostError, CodeHostResult } from "@acharapakha/factory-ports/code-host";

export type HttpTransport = (request: Request) => Promise<Response>;

export const ok = <T>(value: T): CodeHostResult<T> => ({ ok: true, value });
export const fail = (error: CodeHostError): CodeHostResult<never> => ({ ok: false, error });
export const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
export function validRepo(owner: unknown, name: unknown): boolean {
  return (
    typeof owner === "string" &&
    /^[A-Za-z0-9][A-Za-z0-9-]*$/.test(owner) &&
    typeof name === "string" &&
    /^[\w.-]+$/.test(name) &&
    name !== "." &&
    name !== ".."
  );
}
export const invalid = (field: string) => fail({ kind: "invalid_spec", field, reason: "Invalid GitHub configuration" });
export const authFailed = (reason: string) => fail({ kind: "auth_failed", reason });
export const unavailable = (reason: string, statusCode: number | null = null) =>
  fail({ kind: "unavailable", reason, statusCode, retryable: statusCode === null || statusCode >= 500 });

export function apiBase(value: string): CodeHostResult<string> {
  try {
    const url = new URL(value);
    const local = /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?(?:\/|$)/i.test(value);
    if (
      ((url.protocol === "https:" && /^https:\/\/[^/]/i.test(value)) || (local && url.protocol === "http:")) &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      !/[\\\s?#]/.test(value)
    ) {
      return ok(url.href.replace(/\/$/, ""));
    }
  } catch {
    // Do not echo the URL. It could contain credentials.
  }
  return fail({ kind: "policy_violation", rule: "api_base_url", reason: "GitHub requires HTTPS or loopback HTTP" });
}

function seconds(value: string | null): number | undefined {
  if (value === null || !/^\d+$/.test(value)) return undefined;
  const ms = Number(value) * 1000;
  return ms <= 8640000000000000 ? ms : undefined;
}

// Redact by construction. Only numeric status and timing fields survive an upstream failure.
function rejected({ status, headers }: Response, now: number): CodeHostResult<never> {
  if (status === 401) return authFailed("GitHub rejected authentication");
  const retry = headers.get("retry-after");
  const exhausted = headers.get("x-ratelimit-remaining") === "0";
  if (status === 429 || (status === 403 && (exhausted || retry !== null))) {
    const reset = seconds(headers.get("x-ratelimit-reset"));
    const date = retry === null ? NaN : Date.parse(retry);
    const delay = seconds(retry) ?? (Number.isFinite(date) ? date - now : undefined);
    const untilReset = reset !== undefined && exhausted ? reset - now : undefined;
    return fail({
      kind: "rate_limited",
      retryAfterMs: Math.max(0, delay ?? untilReset ?? 60000, untilReset ?? 0),
      ...(reset === undefined ? {} : { resetAtIso: new Date(reset).toISOString() }),
    });
  }
  if (status === 403) return fail({ kind: "permission_denied", reason: "GitHub denied access" });
  return unavailable("GitHub request failed", status);
}

export interface Reply {
  readonly status: number;
  readonly body: unknown;
  readonly link: string | null;
}

export function client(transport: HttpTransport, timeoutMs: number, now: () => number) {
  return async function request(
    url: string,
    method: "POST" | "GET" | "DELETE",
    bearer: string,
    body?: unknown,
  ): Promise<CodeHostResult<Reply>> {
    try {
      const response = await transport(
        new Request(url, {
          method,
          redirect: "error",
          signal: AbortSignal.timeout(timeoutMs),
          headers: {
            Accept: "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
            "User-Agent": "factory-connector-github/1",
            Authorization: `Bearer ${bearer}`,
            ...(body === undefined ? {} : { "Content-Type": "application/json" }),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }),
      );
      if (!response.ok) {
        void response.body?.cancel().catch(() => undefined);
        return rejected(response, now());
      }
      // Minting must inspect even an unexpected success so it can revoke an issued token.
      const { status } = response;
      if (method !== "POST" && status !== (method === "DELETE" ? 204 : 200))
        return unavailable("Unexpected GitHub status", status);
      return ok({ status, body: status === 204 ? null : await response.json(), link: response.headers.get("link") });
    } catch (error) {
      const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
      return unavailable(timedOut ? "GitHub request timed out" : "GitHub request or response failed");
    }
  };
}

/** Accept GitHub's pagination links only on the same endpoint. An unreadable link cannot prove completion. */
function nextPage(link: string | null, current: string): CodeHostResult<string | null> {
  if (link === null) return ok(null);
  let next: string | null = null;
  for (const entry of link.split(/,\s*(?=<)/)) {
    const match = /^\s*<([^<>\s]+)>\s*;\s*rel\s*=\s*(?:"([\w -]+)"|([\w-]+))\s*$/i.exec(entry);
    if (!match?.[1]) return unavailable("Invalid pagination link");
    const rel = match[2] ?? match[3];
    if (!rel?.toLowerCase().split(" ").includes("next")) continue;
    const url = URL.parse(match[1], current);
    const base = new URL(current);
    if (
      next !== null ||
      !url ||
      url.origin !== base.origin ||
      url.pathname !== base.pathname ||
      url.username ||
      url.password ||
      url.hash
    ) {
      return unavailable("Unsafe pagination link");
    }
    next = url.href;
  }
  return ok(next);
}

export async function pages(
  first: string,
  maxPages: number,
  get: (url: string) => Promise<CodeHostResult<Reply>>,
): Promise<CodeHostResult<readonly unknown[]>> {
  const result: unknown[] = [];
  let url = first;
  for (let i = 0; i < maxPages; i++) {
    const response = await get(url);
    if (!response.ok) return response;
    result.push(response.value.body);
    const next = nextPage(response.value.link, url);
    if (!next.ok) return next;
    if (next.value === null) return ok(result);
    url = next.value;
  }
  return unavailable("Incomplete pagination");
}
