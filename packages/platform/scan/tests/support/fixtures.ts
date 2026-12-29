// Obviously fake credential-shaped values for the tests. Each is assembled at run time from
// its prefix, the word FAKE and seeded filler, so no token-shaped literal sits in the repo
// for a secret scanner to flag, and none could be mistaken for a live value.

import { join } from "node:path";
import { GITLEAKS } from "@acharapakha/factory-platform/scan";

/** The binary `scripts/fetch-gitleaks.ts` puts in place before the tests run. */
export const binaryPath = join(import.meta.dirname, "..", "..", ".cache", `gitleaks-${GITLEAKS.version}`, "gitleaks");

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

/** Deterministic filler with enough variety for entropy-gated rules. */
export function filler(seed: number, length: number): string {
  let state = seed >>> 0;
  let out = "";
  for (let i = 0; i < length; i += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    out += ALPHABET[state % ALPHABET.length];
  }
  return out;
}

const fake = (prefix: string, seed: number, length = 40): string => `${prefix}FAKE${filler(seed, length)}`;
const b64url = (text: string): string => Buffer.from(text).toString("base64url");

/** One value per provider token format, each found by exactly one rule. */
export const PROVIDER_TOKENS = {
  /** claude subscription access token (`setup-token`). */
  "anthropic-oauth-token": fake(["sk", "ant", "oat01", ""].join("-"), 1),
  /** agy (Google login) access token. */
  "google-oauth-access-token": fake(["ya29", ""].join("."), 2),
  /** agy (Google login) refresh token. */
  "google-oauth-refresh-token": fake(["1", "", "0"].join("/"), 3),
  /** codex (ChatGPT login) access and id tokens are JWTs: gitleaks' default `jwt` rule. */
  jwt: [
    b64url(JSON.stringify({ alg: "none", typ: "JWT" })),
    b64url(JSON.stringify({ sub: `FAKE-test-user-${filler(4, 12)}`, exp: 4102444800 })),
    `FAKE${filler(5, 30)}`,
  ].join("."),
} as const;

/** A per-run placeholder: the shape sandboxes hold, which is not a secret. */
export const PLACEHOLDER = `${["sk", "ant", "oat01", "PH"].join("-")}-0193a5c2-7e4b-7c1d-9a2f-3b5c6d7e8f90-${filler(6, 16)}`;

/** Near misses: one per factory rule, shaped like its token but outside its format. None is a finding. */
export const NEAR_MISSES = {
  "anthropic-oauth-token": `${["sk", "ant", "oat01", ""].join("-")}FAKE${filler(11, 8)}`,
  "google-oauth-access-token": `${["ya29", ""].join("_")}FAKE${filler(12, 40)}`,
  "google-oauth-refresh-token": `${["1", "", "1"].join("/")}FAKE${filler(13, 40)}`,
  /** A placeholder whose run id is not a UUID: not the placeholder format, so it is a token. */
  placeholder: `${["sk", "ant", "oat01", "PH"].join("-")}-${filler(14, 60)}`,
} as const;
