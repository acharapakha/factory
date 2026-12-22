/** The same shape as kernel's Result, with no package dependency. */
export type ClientAuthResult<P> =
  { readonly ok: true; readonly value: P } | { readonly ok: false; readonly error: "unauthenticated" | "unavailable" };

/** A request-bound authenticator. The binding supplies the verified client principal type. */
export interface ClientAuth<P> {
  /** Refuse invalid or expired logins and report store outages separately. */
  authenticate(): Promise<ClientAuthResult<P>>;
}
