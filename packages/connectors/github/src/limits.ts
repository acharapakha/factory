import { CALL_LEAVES_WITHIN_MS } from "@acharapakha/factory-ports/code-host";

const MINUTE_MS = 60_000;

/** How long after its start an operation may still send its write. */
export const WRITE_WITHIN_MS = 2 * MINUTE_MS;

/** The longest `timeoutMs` a host may configure for one request or one step of Git. */
export const MAX_REQUEST_MS = MINUTE_MS;

/** GitHub ends a REST request ten seconds after it took it. The rest is reserve. */
const HOST_ENDS_WITHIN_MS = MINUTE_MS;

/**
 * The time after a recorded dispatch when no write of a living worker can still land. It is the sum of every limit on
 * the way, so none of them can grow without it.
 */
export const SETTLE_TIME = `${(CALL_LEAVES_WITHIN_MS + WRITE_WITHIN_MS + MAX_REQUEST_MS + HOST_ENDS_WITHIN_MS) / MINUTE_MS}m`;
