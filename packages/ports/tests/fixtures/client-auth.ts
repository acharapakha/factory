import type { ClientAuthResult } from "@acharapakha/factory-ports/client-auth";
import { clientAuthConformance } from "@acharapakha/factory-ports/client-auth/conformance";

type Principal = { id: string; verifiedOwnerChannel: boolean };
const fault = process.env.CLIENT_AUTH_FAULT;
const human = { id: "human", verifiedOwnerChannel: true };
const samples = {
  human: fault === "invalid principal" ? { ...human, id: "" } : human,
  delegated: { id: "delegate", verifiedOwnerChannel: fault === "delegated owner" },
  runOrigin: { id: "run origin", verifiedOwnerChannel: fault === "run-origin owner" },
};

clientAuthConformance(
  "stand-in",
  (scenario, { now, expiresAt, token }) => {
    const success = (value: Principal): ClientAuthResult<Principal> => ({ ok: true, value });
    const refused = { ok: false, error: "unauthenticated" } as const;
    if (fault === "stdout" && scenario === "human") console.log(token);
    return {
      async authenticate() {
        switch (scenario) {
          case "missing":
          case "revoked":
          case "invalidRecord":
            return fault === scenario ? success(human) : refused;
          case "expired":
            return fault === "expiry" || now() < expiresAt ? success(human) : refused;
          case "unavailable":
            return { ok: false, error: "unavailable" };
          case "human":
            if (fault === "stderr") process.stderr.write(token);
            if (fault === "thrown error") throw new Error("failed", { cause: new Error(token) });
            if (fault === "result") {
              return Object.defineProperty(success(human), "token", { value: token });
            }
            return success(samples.human);
          default:
            return success(samples[scenario]);
        }
      },
    };
  },
  samples,
  (value) =>
    typeof value === "object" && value !== null && "id" in value && typeof value.id === "string" && value.id.length > 0,
);
