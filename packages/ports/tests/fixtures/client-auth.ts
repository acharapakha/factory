import type { ClientAuthResult } from "@acharapakha/factory-ports/client-auth";
import { clientAuthCases } from "@acharapakha/factory-ports/client-auth/conformance";

type Principal = { id: string; verifiedOwnerChannel: boolean };
export function authCases(fault: string) {
  const human = { id: "human", verifiedOwnerChannel: true };
  const samples = {
    human: fault === "invalid principal" ? { ...human, id: "" } : human,
    unverifiedHuman: { id: "unverified human", verifiedOwnerChannel: false },
    relayedHuman: { id: "relayed human", verifiedOwnerChannel: false },
    delegated: { id: "delegate", verifiedOwnerChannel: fault === "delegated owner" },
    runOrigin: { id: "run origin", verifiedOwnerChannel: fault === "run-origin owner" },
  };

  return clientAuthCases<Principal>(
    (scenario, { now, expiresAt, token, requestToken }) => {
      const success = (value: Principal): ClientAuthResult<Principal> => ({ ok: true, value });
      const refused = { ok: false, error: "unauthenticated" } as const;
      const unavailable = { ok: false, error: "unavailable" } as const;
      const clock = () => {
        if (fault === "broken clock") return now();
        try {
          return now();
        } catch {
          return NaN;
        }
      };
      if (fault === "stdout" && scenario === "human") console.log(token);
      if (fault === "base64" && scenario === "human") console.log(Buffer.from(token).toString("base64"));
      return {
        async authenticate() {
          switch (scenario) {
            case "missing":
            case "revoked":
            case "invalidRecord":
              return fault === scenario ? success(human) : refused;
            case "unavailable":
              return unavailable;
            case "human":
              if (fault === "stderr") process.stderr.write(token);
              if (fault === "thrown error") throw new Error("failed", { cause: new Error(token) });
              if (fault === "result") {
                return Object.defineProperty(success(human), "token", {
                  get: () => new Uint8Array(Buffer.from(token)),
                });
              }
              break;
          }
          if (fault !== "accepts any token" && requestToken !== token) return refused;
          const time = clock();
          if (fault !== "broken clock" && !Number.isFinite(time)) return unavailable;
          if (fault !== "expiry" && !(time < expiresAt)) return refused;
          const principal = scenario === "invalidToken" ? samples.human : samples[scenario];
          if (fault === "every human is an owner" && (scenario === "unverifiedHuman" || scenario === "relayedHuman")) {
            return success({ ...principal, verifiedOwnerChannel: true });
          }
          return success(principal);
        },
      };
    },
    samples,
    (value) =>
      typeof value === "object" &&
      value !== null &&
      "id" in value &&
      typeof value.id === "string" &&
      value.id.length > 0,
  );
}
