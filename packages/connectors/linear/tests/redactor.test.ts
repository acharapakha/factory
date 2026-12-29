// Black-box tests for request-scoped secret detection across encodings and rotations.

import { describe, expect, test } from "bun:test";
import { createSecretRedactor } from "@acharapakha/factory-connectors/linear";

describe("SecretRedactor", () => {
  // Why: active client secrets and tokens must be detected in raw, encoded, Basic-auth, and binary forms.
  test("detects raw, encoded, Basic-auth, and binary forms of active credentials", () => {
    const redactor = createSecretRedactor();
    const clientId = "linear-client-id-123";
    const clientSecret = ["lin-secret-canary", "9a4e2b8c1d"].join("-");
    const accessToken = "lin-token-canary-6d2e8f4a0c";
    const secretBytes = new TextEncoder().encode(clientSecret);

    redactor.setClientSecret(clientId, secretBytes, clientSecret);
    redactor.setCurrentToken(1, accessToken);

    const secretBuf = Buffer.from(clientSecret, "utf8");
    const basicB64 = Buffer.from(`${clientId}:${clientSecret}`, "utf8").toString("base64");

    for (const candidate of [
      clientSecret,
      secretBuf.toString("base64"),
      secretBuf.toString("base64url"),
      secretBuf.toString("hex"),
      secretBuf.toString("hex").toUpperCase(),
      basicB64,
      accessToken,
      Buffer.from(accessToken, "utf8").toString("base64"),
    ]) {
      expect(redactor.containsSecret(`prefix ${candidate} suffix`), `missed ${candidate.slice(0, 12)}`).toBe(true);
    }
    expect(redactor.containsSecret("unrelated benign text")).toBe(false);
  });

  // Why: rotating credentials must keep both the current generation and any generation still in use by an active request.
  test("keeps only current credentials and those still in use across rotation", () => {
    const redactor = createSecretRedactor();
    const sec1 = "lin-secret-gen-1-canary-aaaa";
    const sec2 = "lin-secret-gen-2-canary-bbbb";
    const tok1 = "lin-token-gen-1-canary-aaaa";
    const tok2 = "lin-token-gen-2-canary-bbbb";
    const tok3 = "lin-token-gen-3-canary-cccc";

    redactor.setClientSecret("cid", new TextEncoder().encode(sec1), sec1);
    redactor.setCurrentToken(1, tok1);
    expect(redactor.containsSecret(`hello ${tok1}`)).toBe(true);
    expect(redactor.containsSecret(`hello ${sec1}`)).toBe(true);

    // Retain gen 1 (simulating in-flight request), rotate client secret and token to gen 2
    const releaseGen1 = redactor.retainToken(1);
    redactor.setClientSecret("cid", new TextEncoder().encode(sec2), sec2);
    redactor.setCurrentToken(2, tok2);
    expect(redactor.containsSecret(tok1), "in-use gen 1 token must still be retained").toBe(true);
    expect(redactor.containsSecret(sec1), "in-use gen 1 client secret must still be retained").toBe(true);
    expect(redactor.containsSecret(tok2), "current gen 2 token must be retained").toBe(true);
    expect(redactor.containsSecret(sec2), "current gen 2 client secret must be retained").toBe(true);

    // Release gen 1 -> both gen 1 token and gen 1 client secret must be evicted immediately
    releaseGen1();
    expect(redactor.containsSecret(tok1), "released non-current gen 1 token must be evicted").toBe(false);
    expect(redactor.containsSecret(sec1), "released non-current gen 1 secret must be evicted").toBe(false);
    expect(redactor.containsSecret(tok2)).toBe(true);
    expect(redactor.containsSecret(sec2)).toBe(true);

    // Rotate from gen 2 (0 refs) to gen 3 -> gen 2 evicted immediately
    redactor.setCurrentToken(3, tok3);
    expect(redactor.containsSecret(tok2), "unused gen 2 must be evicted on rotation").toBe(false);
    expect(redactor.containsSecret(tok3)).toBe(true);
  });
});
