import { createHash, timingSafeEqual } from "node:crypto";
import { type ClientPrincipal, validateClientPrincipal } from "@acharapakha/factory-contracts";
import type { ClientAuth } from "@acharapakha/factory-ports/client-auth";

interface Login {
  readonly digest: string;
  readonly expiresAt: number;
  readonly revoked: boolean;
  readonly principal: unknown;
}

export const hash = (text: string) => createHash("sha256").update(text).digest();
const unavailable = { ok: false, error: "unavailable" } as const;
const refused = { ok: false, error: "unauthenticated" } as const;

export function bindClientAuth(read: () => Promise<readonly Login[]>, now = Date.now) {
  return (credential: string, signal?: AbortSignal): ClientAuth<ClientPrincipal> => {
    const presented = hash(credential);
    return {
      async authenticate() {
        const deadline = signal ?? AbortSignal.timeout(1000);
        if (deadline.aborted) return unavailable;
        const aborted = Promise.withResolvers<null>();
        const stop = () => aborted.resolve(null);
        deadline.addEventListener("abort", stop);
        try {
          const records = await Promise.race([read(), aborted.promise]);
          if (!records || deadline.aborted) return unavailable;
          let match: Login | undefined;
          for (const record of records) {
            if (timingSafeEqual(presented, Buffer.from(record.digest, "hex"))) {
              if (match) return unavailable;
              match = record;
            }
          }
          const time = now();
          if (!Number.isSafeInteger(time) || time < 0) return unavailable;
          if (
            match?.revoked !== false ||
            !Number.isSafeInteger(match.expiresAt) ||
            time >= match.expiresAt ||
            !validateClientPrincipal(match.principal)
          )
            return refused;
          return { ok: true, value: match.principal };
        } catch {
          return unavailable;
        } finally {
          deadline.removeEventListener("abort", stop);
        }
      },
    };
  };
}
