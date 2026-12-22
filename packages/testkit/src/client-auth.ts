import { type ClientPrincipal, type Principal, validatePrincipal } from "@acharapakha/factory-contracts";
import type { ClientAuth, ClientAuthResult } from "@acharapakha/factory-ports/client-auth";

type Login = { readonly principal: Principal; readonly expiresAt: number } | "unavailable";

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
    const { principal, expiresAt } = this.#login;
    if (
      Number.isFinite(expiresAt) &&
      this.#now() < expiresAt &&
      validatePrincipal(principal) &&
      principal.kind === "client"
    ) {
      return { ok: true, value: principal };
    }
    return { ok: false, error: "unauthenticated" };
  }
}
