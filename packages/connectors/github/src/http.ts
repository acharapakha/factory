import { AsyncLocalStorage } from "node:async_hooks";
import { hash } from "node:crypto";
import { EXACT_LIMITS, scanExact } from "@acharapakha/factory-platform/scan";
import type { CodeHostError, CodeHostResult } from "@acharapakha/factory-ports/code-host";
import type { Access } from "./access.ts";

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

export function isTimeout(error: CodeHostError): boolean {
  return error.kind === "unavailable" && error.statusCode === null && error.reason === "GitHub request timed out";
}

const NO_COMMIT = "GitHub has no such commit";

/** Whether the host said that it doesn't have the very commit whose checks were asked for. */
export function isNoCommit(error: CodeHostError): boolean {
  return error.kind === "unavailable" && error.statusCode === 422 && error.reason === NO_COMMIT;
}

/** The commit of a read of its check runs or check suites. */
const checkedCommit = (url: string) =>
  /\/commits\/([0-9a-f]{40}|[0-9a-f]{64})\/check-(?:runs|suites)(?:\?|$)/.exec(url)?.[1];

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

/** Far above what GitHub sends. It keeps one answer from using up the worker's memory. */
const MAX_ANSWER_BYTES = 16 * 1024 * 1024;

class TooLarge extends Error {}

/** Count after decompression. No announced length is trusted. */
async function bounded(response: Response, limit = MAX_ANSWER_BYTES) {
  const chunks: Uint8Array[] = [];
  const reader = response.body?.getReader();
  let size = 0;
  for (let part = await reader?.read(); part && !part.done; part = await reader?.read()) {
    size += part.value.byteLength;
    if (size > limit) {
      void reader?.cancel().catch(() => undefined);
      throw new TooLarge();
    }
    chunks.push(part.value);
  }
  return Buffer.concat(chunks);
}

async function jsonText(response: Response) {
  return new TextDecoder().decode(await bounded(response));
}

async function json(response: Response): Promise<unknown> {
  return JSON.parse(await jsonText(response));
}

export interface Reply {
  readonly status: number;
  readonly body: unknown;
  readonly link: string | null;
  readonly oauthScopes: string | null;
}

// Carry one read deadline through access proofs and pagination without changing concurrent calls.
const readDeadline = new AsyncLocalStorage<{ controller: AbortController; end: number }>();

export function readCheckpoint() {
  const deadline = readDeadline.getStore();
  if (!deadline) return;
  if (performance.now() >= deadline.end) deadline.controller.abort();
  deadline.controller.signal.throwIfAborted();
}

export function outsideRead<T>(work: () => T): T {
  return readDeadline.exit(work);
}

export async function withinRead<T>(ms: number, read: (signal: AbortSignal) => Promise<T>) {
  const controller = new AbortController();
  const end = performance.now() + ms;
  const expired = Promise.withResolvers<never>();
  const timer = setTimeout(() => {
    controller.abort();
    expired.reject(controller.signal.reason);
  }, ms);
  try {
    const value = await Promise.race([readDeadline.run({ controller, end }, read, controller.signal), expired.promise]);
    if (performance.now() >= end) throw new Error("Read timed out");
    return value;
  } finally {
    clearTimeout(timer);
  }
}

interface KeptAnswer {
  etag: string;
  text: string;
  bytes: number;
  oauthScopes: string | null;
}

function fullPage(url: URL, body: unknown) {
  const size = url.searchParams.get("per_page");
  if (Array.isArray(body)) return body.length >= Number(size ?? 30);
  return size !== null && record(body) && Object.values(body).some((v) => Array.isArray(v) && v.length >= Number(size));
}

export function client(transport: HttpTransport, timeoutMs: number, now: () => number) {
  const answers = new Map<string, KeptAnswer>();
  let bytes = 0;
  function forget(key: string) {
    bytes -= answers.get(key)?.bytes ?? 0;
    answers.delete(key);
  }

  function replace(key: string, answer: KeptAnswer | undefined) {
    // Reinsertion moves a confirmed answer to the newest end.
    forget(key);
    if (!answer) return;
    answers.set(key, answer);
    bytes += answer.bytes;
    for (const oldest of answers.keys()) {
      if (answers.size <= 500 && bytes <= 32 * 1024 * 1024) break;
      forget(oldest);
    }
  }

  return async function request(
    url: string,
    method: "POST" | "GET" | "GET_LOG" | "DELETE" | "PATCH" | "PUT",
    bearer: string,
    body?: unknown,
  ): Promise<CodeHostResult<Reply>> {
    const endpoint = method === "GET" ? URL.parse(url) : null;
    const key = endpoint?.pathname.startsWith("/repos/") ? hash("sha256", `${bearer}\n${url}`) : undefined;
    let kept = key ? answers.get(key) : undefined;
    let next: KeptAnswer | undefined;
    try {
      readCheckpoint();
      const signal = readDeadline.getStore()?.controller.signal ?? AbortSignal.timeout(timeoutMs);
      const log = method === "GET_LOG";
      const send = (etag?: string) =>
        transport(
          new Request(url, {
            method: log ? "GET" : method,
            redirect: log ? "manual" : "error",
            cache: "no-store",
            signal,
            headers: {
              Accept: "application/vnd.github+json",
              "X-GitHub-Api-Version": log ? "2026-03-10" : "2022-11-28",
              "User-Agent": "factory-connector-github/1",
              Authorization: `Bearer ${bearer}`,
              ...(etag && { "If-None-Match": etag }),
              ...(body === undefined ? {} : { "Content-Type": "application/json" }),
            },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          }),
        );
      let response = await send(kept?.etag);
      if (response.status === 304 && key && kept) {
        const { headers } = response;
        if (!headers.has("link") && (headers.get("age") ?? "0") === "0") {
          const oauthScopes = headers.get("x-oauth-scopes") ?? kept.oauthScopes;
          next = oauthScopes === kept.oauthScopes ? kept : { ...kept, oauthScopes };
          return ok({ status: 200, body: JSON.parse(kept.text), link: null, oauthScopes });
        }
        if (answers.get(key) === kept) forget(key);
        kept = undefined;
        readCheckpoint();
        response = await send();
      }
      if (log) {
        void response.body?.cancel().catch(() => undefined);
        if (response.status !== 302 || response.redirected) return rejected(response, now());
        return ok({ status: 302, body: response.headers.get("location"), link: null, oauthScopes: null });
      }
      if (response.status === 422 && method === "POST" && url.endsWith("/pulls")) {
        const error: unknown = await json(response);
        const duplicate = (value: unknown) =>
          record(value) &&
          ((value.resource === "PullRequest" && value.code === "already_exists") ||
            (typeof value.message === "string" && /\bpull request already exists\b/i.test(value.message)));
        if (duplicate(error) || (record(error) && Array.isArray(error.errors) && error.errors.some(duplicate)))
          return fail({ kind: "conflict", resource: "pr", reason: "pr_already_exists" });
        return rejected(response, now());
      }
      const commit = method === "GET" && response.status === 422 ? checkedCommit(url) : undefined;
      if (commit !== undefined) {
        // GitHub answers 422 to other things too. Only the message tells them apart.
        const error: unknown = await json(response).catch((cause: unknown) => {
          if (cause instanceof TooLarge) throw cause;
          return null;
        });
        if (record(error) && error.message === `No commit found for SHA: ${commit}`) return unavailable(NO_COMMIT, 422);
        return rejected(response, now());
      }
      if (!response.ok) {
        void response.body?.cancel().catch(() => undefined);
        return rejected(response, now());
      }
      const age = response.headers.get("age");
      if (method === "GET" && age !== null && age !== "0") return unavailable("Cached GitHub response");
      // Minting must inspect even an unexpected success so it can revoke an issued token.
      const { status } = response;
      if (method !== "POST" && status !== (method === "DELETE" ? 204 : 200))
        return unavailable("Unexpected GitHub status", status);
      if (method === "POST" && status === 201 && url.endsWith("/rerun-failed-jobs")) {
        void response.body?.cancel().catch(() => undefined);
        return ok({ status, body: null, link: null, oauthScopes: null });
      }
      const text = status === 204 ? "null" : await jsonText(response);
      const payload: unknown = JSON.parse(text);
      if (JSON.stringify(payload).includes(bearer)) return unavailable("Invalid GitHub response");
      const link = response.headers.get("link");
      const oauthScopes = response.headers.get("x-oauth-scopes");
      const etag = response.headers.get("etag");
      if (key && endpoint && status === 200 && etag && link === null && !fullPage(endpoint, payload)) {
        const size = Buffer.byteLength(text);
        if (size <= 2 * 1024 * 1024) next = { etag, text, bytes: size, oauthScopes };
      }
      return ok({ status, body: payload, link, oauthScopes });
    } catch (error) {
      // No status code, as for a broken answer: a write then counts as unknown and isn't sent again.
      if (error instanceof TooLarge) return unavailable("GitHub response too large");
      const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
      return unavailable(timedOut ? "GitHub request timed out" : "GitHub request or response failed");
    } finally {
      // Drop the previous answer on any failure, but leave a concurrent replacement alone.
      if (key && answers.get(key) === kept) replace(key, next);
    }
  };
}

/** Only the page number may change. A previously advertised last page remains binding. */
function nextPage(
  link: string | null,
  first: URL,
  allowed: ReadonlySet<string>,
  page: number,
  last: number | undefined,
) {
  let next: number | null = null;
  for (const entry of link?.split(/,\s*(?=<)/) ?? []) {
    const match = /^\s*<([^<>\s]+)>\s*;\s*rel\s*=\s*(?:"([\w -]+)"|([\w-]+))\s*$/i.exec(entry);
    if (!match?.[1]) return unavailable("Invalid pagination link");
    const rel = (match[2] ?? match[3])?.toLowerCase().split(" ");
    const url = URL.parse(match[1], first);
    if (!url || !rel) return unavailable("Invalid pagination link");
    const numbers = url.searchParams.getAll("page");
    const number = Number(numbers[0]);
    url.searchParams.delete("page");
    url.searchParams.sort();
    // Checks can have numeric repository links without a repository lookup. Use only the page number.
    // The next request always uses the original repository name, commit and endpoint.
    const numeric = url.pathname.match(
      /\/repositories\/[1-9][0-9]*(?=\/commits\/[a-f0-9]+\/(?:check-runs|check-suites|status)$)/,
    );
    const alias =
      numeric &&
      allowed.size === 1 &&
      first.href.replace(/\/repos\/[^/]+\/[^/]+(?=\/commits\/)/, numeric[0]) === url.href;
    if (
      (!allowed.has(url.href) && !alias) ||
      numbers.length !== 1 ||
      !Number.isSafeInteger(number) ||
      number < 1 ||
      String(number) !== numbers[0]
    ) {
      return unavailable("Unsafe pagination link");
    }
    if (rel.includes("last")) {
      if (last !== undefined && last !== number) return unavailable("Incomplete pagination");
      last = number;
    }
    if (rel.includes("next")) {
      if (next !== null || number !== page + 1) return unavailable("Incomplete pagination");
      next = number;
    }
  }
  if (last !== undefined && (page > last || (next === null) !== (page === last))) {
    return unavailable("Incomplete pagination");
  }
  return ok({ next, last });
}

export async function pages(
  first: string,
  maxPages: number,
  get: (url: string) => Promise<CodeHostResult<Reply>>,
  aliases: ReadonlyMap<string, string> = new Map(),
  onPage?: () => void,
): Promise<CodeHostResult<readonly unknown[]>> {
  const result: unknown[] = [];
  const endpoint = new URL(first);
  endpoint.searchParams.sort();
  const allowed = new Set([endpoint.href]);
  for (const [prefix, alias] of aliases) {
    if (endpoint.href.startsWith(`${prefix}/`)) allowed.add(alias + endpoint.href.slice(prefix.length));
  }
  let last: number | undefined;
  let url = first;
  for (let i = 0; i < maxPages; i++) {
    const response = await get(url);
    if (!response.ok) return response;
    result.push(response.value.body);
    onPage?.();
    const next = nextPage(response.value.link, endpoint, allowed, i + 1, last);
    if (!next.ok) return next;
    if (next.value.next === null) return ok(result);
    const request = new URL(first);
    request.searchParams.set("page", String(next.value.next));
    url = request.href;
    last = next.value.last;
  }
  return unavailable("Incomplete pagination");
}

/** GitHub keeps logs on a domain where anybody can take a name, so the form of a name alone proves nothing. */
const LOG_HOST = /^productionresultssa\d{1,3}\.blob\.core\.windows\.net$/;

/** GitHub publishes the exact names that Actions uses. */
async function isLogHost(hostname: string, access: Access, baseUrl: string) {
  if (!LOG_HOST.test(hostname)) return false;
  const meta = await access.send(`${baseUrl}/meta`, "GET");
  if (!meta.ok || !record(meta.value.body)) return false;
  const { domains } = meta.value.body;
  return record(domains) && Array.isArray(domains.actions) && domains.actions.includes(hostname);
}

/**
 * One authenticated read of the address, one of the published hosts, one anonymous download. Neither URL nor upstream
 * text belongs in an error.
 */
export async function stepLog(
  transport: HttpTransport,
  signal: AbortSignal,
  access: Access,
  { baseUrl, repoUrl }: { readonly baseUrl: string; readonly repoUrl: string },
  jobId: number,
  step: number,
) {
  const redirect = await access.send(`${repoUrl}/actions/jobs/${jobId}/steps/${step}/logs`, "GET_LOG");
  if (!redirect.ok) return;
  const location = redirect.value.body;
  const bearer = access.token.reveal();
  if (
    typeof location !== "string" ||
    /[^\x21-\x7e]|\\/.test(location) ||
    location.includes(bearer) ||
    !/^https:\/\/[^/]/i.test(location)
  )
    return;
  const url = URL.parse(location);
  if (url?.protocol !== "https:" || url.port || url.username || url.password || url.hash) return;
  readCheckpoint();
  for (const address of new Set([location, url.href])) {
    const decoded = decodeURIComponent(address);
    if (/[^\x21-\x7e]/.test(decoded) || /%[0-9a-f]{2}/i.test(decoded) || decoded.includes(bearer)) return;
    const exact = scanExact(Buffer.from(address), [bearer]);
    if (!exact.ok || exact.value.length) return;
  }
  if (!(await isLogHost(url.hostname, access, baseUrl))) return;
  readCheckpoint();
  const init = { signal, cache: "no-store", credentials: "omit" } as const;
  const response = await transport(new Request(url, { ...init, redirect: "error" }));
  if (response.status !== 200 || response.redirected || response.headers.has("content-range")) {
    void response.body?.cancel().catch(() => undefined);
    return;
  }
  const raw = await bounded(response, EXACT_LIMITS.maxInputBytes);
  return { raw, withheld: [bearer, location, url.href] };
}
