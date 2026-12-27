/**
 * The authentication and version-negotiation error, served as application/problem+json (RFC 9457). Frozen at major 1 so a client of any age decodes it: it refers to no other family, and the bootstrap-frozen check allows no change but new code values and documentation. Its code is open: a client keeps an unknown code as a string.
 */
export interface BootstrapProblem {
  /**
   * urn:factory:problem:<code>.
   */
  type: string;
  /**
   * A short summary of the code; the same for every occurrence (RFC 9457 §3.1.3).
   */
  title: string;
  /**
   * The HTTP status of the response that carries it.
   */
  status: number;
  /**
   * rate_limited is reserved; nothing produces it in major 1. For login_unavailable, the caller's login could not be checked, it may still be valid.
   */
  code:
    | "unauthenticated"
    | "login_unavailable"
    | "client_too_old"
    | "unsupported_version"
    | "invalid_request"
    | "access_denied"
    | "rate_limited"
    | "scan_timeout"
    | (string & {});
  retryable: boolean;
  correlationId: string;
  requestedMajor?: number;
  minimumSupportedMajor?: number;
  currentMajor?: number;
  family?: string;
  upgradeHint?: string;
  retryAfterMs?: number;
}
