import { type ClientPrincipal, validateClientPrincipal } from "@acharapakha/factory-contracts";
import type { ClientAuth, ClientAuthResult } from "@acharapakha/factory-ports/client-auth";

type Login =
  | Readonly<{ principal: unknown; expiresAt: number; token: string; requestToken: string; revoked?: boolean }>
  | "unavailable"
  | undefined;

/** A request-bound fake over a synthetic login, with expiry in clock milliseconds. */
export class FakeClientAuth implements ClientAuth<ClientPrincipal> {
  readonly #login: Login;
  readonly #now: () => number;

  constructor(login: Login, now: () => number) {
    this.#login = login;
    this.#now = now;
  }

  async authenticate(): Promise<ClientAuthResult<ClientPrincipal>> {
    if (this.#login === "unavailable") return { ok: false, error: "unavailable" };
    if (
      typeof this.#login !== "object" ||
      this.#login === null ||
      this.#login.revoked === true ||
      this.#login.requestToken !== this.#login.token
    ) {
      return { ok: false, error: "unauthenticated" };
    }

    let now: number;
    try {
      now = this.#now();
    } catch {
      return { ok: false, error: "unavailable" };
    }
    if (!Number.isFinite(now)) return { ok: false, error: "unavailable" };

    const { principal, expiresAt } = this.#login;
    if (Number.isFinite(expiresAt) && now < expiresAt && validateClientPrincipal(principal)) {
      return { ok: true, value: principal };
    }
    return { ok: false, error: "unauthenticated" };
  }
}
