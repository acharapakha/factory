// Fixed-endpoint Linear HTTP transport with redirect rejection and GraphQL HTTP 200 partial-error guard.

import type { WorkSourceError } from "@acharapakha/factory-ports/work-source";

export const LINEAR_GRAPHQL_URL = "https://api.linear.app/graphql";
export const LINEAR_OAUTH_TOKEN_URL = "https://api.linear.app/oauth/token";
export const DEFAULT_TIMEOUT_MS = 15_000;

export type LinearEndpointTarget = "graphql" | "oauth_token";

export interface LinearTransportRequest {
  readonly target: LinearEndpointTarget;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
  readonly timeoutMs: number;
}

export interface LinearTransportResponse {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

export interface LinearTransport {
  post(request: LinearTransportRequest): Promise<LinearTransportResponse>;
}

/** Creates the production Linear transport pinned to hardcoded Linear HTTPS endpoints with redirect="error". */
export function createFetchLinearTransport(
  options: { readonly fetch?: (...args: Parameters<typeof globalThis.fetch>) => Promise<Response> } = {},
): LinearTransport {
  const fetchFn = options.fetch ?? globalThis.fetch;
  return {
    async post(request: LinearTransportRequest): Promise<LinearTransportResponse> {
      const url = request.target === "oauth_token" ? LINEAR_OAUTH_TOKEN_URL : LINEAR_GRAPHQL_URL;
      const response = await fetchFn(url, {
        method: "POST",
        headers: request.headers,
        body: request.body,
        redirect: "error",
        signal: AbortSignal.timeout(request.timeoutMs),
      });
      if (response.status >= 300 && response.status < 400) {
        throw new Error(`HTTP redirect (${response.status}) rejected for Linear endpoint`);
      }
      const headers: Record<string, string> = {};
      response.headers.forEach((value, key) => {
        headers[key.toLowerCase()] = value;
      });
      return { status: response.status, headers, body: await response.text() };
    },
  };
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

export function normalizeUuid(value: unknown): string | null {
  return isUuid(value) ? value.toLowerCase() : null;
}

export interface MutationReceiptSpec {
  readonly rootField: string;
  readonly idPath: readonly string[];
}

function validateMutationData(
  data: Record<string, unknown>,
  operation: string,
  receipt: MutationReceiptSpec | undefined,
): GraphqlClassification {
  if (receipt === undefined || receipt.rootField.length === 0 || receipt.idPath.length === 0) {
    return failEnvelope(true, operation, "Linear GraphQL mutation lacked receipt specification");
  }
  const keys = Object.keys(data);
  if (keys.length !== 1 || !Object.hasOwn(data, receipt.rootField)) {
    return failEnvelope(true, operation, "Linear GraphQL mutation returned unexpected root field");
  }
  const payload = data[receipt.rootField];
  if (!isRecord(payload)) {
    return failEnvelope(true, operation, "Linear GraphQL mutation returned malformed payload");
  }
  if (payload.success === false) {
    return {
      ok: false,
      error: { kind: "unavailable", statusCode: 200, reason: "Linear GraphQL mutation reported success=false" },
    };
  }
  if (payload.success !== true) {
    return failEnvelope(true, operation, "Linear GraphQL mutation lacked confirmed success and id");
  }
  let current: unknown = payload;
  for (const segment of receipt.idPath) {
    if (!isRecord(current) || !Object.hasOwn(current, segment)) {
      current = undefined;
      break;
    }
    current = current[segment];
  }
  if (!isUuid(current)) {
    return failEnvelope(true, operation, "Linear GraphQL mutation lacked confirmed success and id");
  }
  return { ok: true, data };
}

type MappedCode = "rate_limited" | "unauthenticated" | "forbidden" | "conflict" | "invalid_input" | "not_found";

const CODE_MAP: Readonly<Record<string, MappedCode>> = {
  RATELIMITED: "rate_limited",
  AUTHENTICATION_ERROR: "unauthenticated",
  FORBIDDEN: "forbidden",
  CONFLICT: "conflict",
  DUPLICATE: "conflict",
  INPUT_ERROR: "invalid_input",
  INVALID_INPUT: "invalid_input",
  BAD_USER_INPUT: "invalid_input",
  ENTITY_NOT_FOUND: "not_found",
  NOT_FOUND: "not_found",
};

function mapGraphqlCode(code: string | undefined): MappedCode | null {
  return code !== undefined ? (CODE_MAP[code] ?? null) : null;
}

function errorForKind(kind: MappedCode, operation: string, retryAfterMs: number): GraphqlClassification {
  switch (kind) {
    case "rate_limited":
      return { ok: false, isRateLimited: true, error: { kind: "rate_limited", retryAfterMs } };
    case "unauthenticated":
      return { ok: false, error: { kind: "unauthenticated", reason: "Linear GraphQL authentication error" } };
    case "forbidden":
      return { ok: false, error: { kind: "forbidden", reason: "Linear GraphQL request forbidden" } };
    case "conflict":
      return { ok: false, error: { kind: "conflict", resource: "issue", message: "Linear GraphQL conflict" } };
    case "invalid_input":
      return { ok: false, error: { kind: "invalid_input", field: operation, reason: "Linear GraphQL invalid input" } };
    case "not_found":
      return { ok: false, error: { kind: "not_found", resource: "issue", id: operation } };
  }
}

function failEnvelope(isMutation: boolean, operation: string, reason: string): GraphqlClassification {
  return isMutation
    ? { ok: false, error: { kind: "ambiguous_uncertain", operation, reason } }
    : { ok: false, error: { kind: "malformed_payload", reason } };
}

export type GraphqlClassification =
  | { readonly ok: true; readonly data: Record<string, unknown> }
  | { readonly ok: false; readonly error: WorkSourceError; readonly isRateLimited?: boolean };

export type ClassifyGraphqlResponseOptions =
  | {
      readonly body: string;
      readonly operation: string;
      readonly isMutation: false;
      readonly retryAfterMs?: number;
    }
  | {
      readonly body: string;
      readonly operation: string;
      readonly isMutation: true;
      readonly mutationReceipt: MutationReceiptSpec;
      readonly retryAfterMs?: number;
    };

/**
 * Classifies an HTTP 200 GraphQL response body with fixed diagnostic texts:
 * - Malformed envelopes or errors fields fail closed.
 * - Errors alongside non-null data fail closed (`ambiguous_uncertain` for mutations, `unavailable` for reads).
 * - Mutations are classified only when every error agrees on a known code; otherwise `ambiguous_uncertain`.
 */
export function classifyGraphqlResponse(options: ClassifyGraphqlResponseOptions): GraphqlClassification {
  let parsed: unknown;
  try {
    parsed = JSON.parse(options.body);
  } catch {
    return failEnvelope(options.isMutation, options.operation, "Linear returned non-JSON GraphQL response");
  }
  if (!isRecord(parsed)) {
    return failEnvelope(options.isMutation, options.operation, "Linear GraphQL response was not a JSON object");
  }

  if (parsed.errors !== undefined) {
    if (!Array.isArray(parsed.errors) || parsed.errors.length === 0 || !parsed.errors.every(isRecord)) {
      return failEnvelope(options.isMutation, options.operation, "Linear GraphQL response had malformed errors field");
    }

    if (parsed.data !== undefined && parsed.data !== null) {
      return options.isMutation
        ? {
            ok: false,
            error: {
              kind: "ambiguous_uncertain",
              operation: options.operation,
              reason: "GraphQL mutation returned partial data with errors",
            },
          }
        : {
            ok: false,
            error: { kind: "unavailable", statusCode: 200, reason: "GraphQL query returned partial data with errors" },
          };
    }

    const mapped = parsed.errors.map((item) =>
      mapGraphqlCode(
        isRecord(item.extensions) && typeof item.extensions.code === "string" ? item.extensions.code : undefined,
      ),
    );
    const retryAfterMs = options.retryAfterMs ?? 1_000;

    if (options.isMutation) {
      const first = mapped[0];
      if (first !== null && first !== undefined && mapped.every((k) => k === first)) {
        return errorForKind(first, options.operation, retryAfterMs);
      }
      return {
        ok: false,
        error: {
          kind: "ambiguous_uncertain",
          operation: options.operation,
          reason: "GraphQL mutation returned unclassified or mixed errors",
        },
      };
    }

    for (const kind of [
      "rate_limited",
      "unauthenticated",
      "forbidden",
      "conflict",
      "invalid_input",
      "not_found",
    ] as const) {
      if (mapped.includes(kind)) return errorForKind(kind, options.operation, retryAfterMs);
    }
    return { ok: false, error: { kind: "unavailable", statusCode: 200, reason: "GraphQL query failed" } };
  }

  if (!isRecord(parsed.data)) {
    return failEnvelope(options.isMutation, options.operation, "Linear GraphQL response omitted data object");
  }
  return options.isMutation
    ? validateMutationData(parsed.data, options.operation, options.mutationReceipt)
    : { ok: true, data: parsed.data };
}
