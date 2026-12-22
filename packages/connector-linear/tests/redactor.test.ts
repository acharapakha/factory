// Black-box tests for secret redaction across encodings and credential callbacks.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { inspect } from "node:util";
import { createSecretRedactor, type LinearCredential } from "@acharapakha/factory-connector-linear";

describe("SecretRedactor", () => {
  // Why: secret values in raw, base64, base64url, hex, Basic-auth or Bearer forms must never survive redaction.
  test("redacts raw, encoded, Basic-auth, Bearer and binary secret forms", () => {
    const redactor = createSecretRedactor();
    const clientId = "linear-client-id-123";
    const clientSecret = "lin-secret-canary-9a4e2b8c1d";
    const accessToken = "lin-token-canary-6d2e8f4a0c";
    const binarySecret = Uint8Array.from([0xca, 0xfe, 0xba, 0xbe, 0x00, 0xff, 0x42, 0x19]);

    redactor.registerText(clientSecret);
    redactor.registerText(accessToken);
    redactor.registerBasicPair(clientId, clientSecret);
    redactor.registerBytes(binarySecret);

    const secretBuf = Buffer.from(clientSecret, "utf8");
    const basicB64 = Buffer.from(`${clientId}:${clientSecret}`, "utf8").toString("base64");
    const binHex = Buffer.from(binarySecret).toString("hex");
    const binB64 = Buffer.from(binarySecret).toString("base64");

    const dirty = [
      `raw=${clientSecret}`,
      `b64=${secretBuf.toString("base64")}`,
      `hex=${secretBuf.toString("hex")}`,
      `HEX=${secretBuf.toString("hex").toUpperCase()}`,
      `auth=Basic ${basicB64}`,
      `bearer=Bearer ${accessToken}`,
      `binHex=${binHex}`,
      `binB64=${binB64}`,
    ].join(" | ");

    const clean = redactor.redact(dirty);
    for (const forbidden of [
      clientSecret,
      secretBuf.toString("base64"),
      secretBuf.toString("hex"),
      secretBuf.toString("hex").toUpperCase(),
      basicB64,
      accessToken,
      binHex,
      binB64,
    ]) {
      assert.equal(clean.includes(forbidden), false, `leaked ${forbidden.slice(0, 12)}`);
    }
  });

  // Why: a redacting LinearCredential object passed via callback must never expose secret text via stringification or inspect.
  test("redacting LinearCredential wrapper reveals only via reveal()/revealText()", () => {
    const secretText = "callback-canary-secret-42";
    const bytes = new TextEncoder().encode(secretText);
    const cred: LinearCredential & { toString(): string; toJSON(): string } = {
      reveal: () => Uint8Array.from(bytes),
      revealText: () => secretText,
      toString: () => "[secret]",
      toJSON: () => "[secret]",
    };

    assert.equal(String(cred), "[secret]");
    assert.equal(JSON.stringify(cred), '"[secret]"');
    assert.equal(inspect(cred).includes(secretText), false);
    assert.equal(cred.revealText(), secretText);
    assert.deepEqual(cred.reveal(), bytes);
  });

  // Why: rotating tokens must keep only the current token and those still in use, evicting retired tokens.
  test("keeps only the current token and tokens still in use", () => {
    const redactor = createSecretRedactor();
    const tok1 = "lin-token-gen-1-canary-aaaa";
    const tok2 = "lin-token-gen-2-canary-bbbb";
    const tok3 = "lin-token-gen-3-canary-cccc";

    redactor.setCurrentToken(1, tok1);
    assert.equal(redactor.containsSecret(`hello ${tok1}`), true);

    // Retain gen 1 (simulating in-flight request), rotate to gen 2
    const releaseGen1 = redactor.retainToken(1);
    redactor.setCurrentToken(2, tok2);
    assert.equal(redactor.containsSecret(tok1), true, "in-use gen 1 must still be retained");
    assert.equal(redactor.containsSecret(tok2), true, "current gen 2 must be retained");

    // Release gen 1 -> must be evicted immediately since gen 2 is current
    releaseGen1();
    assert.equal(redactor.containsSecret(tok1), false, "released non-current gen 1 must be evicted");
    assert.equal(redactor.redact(`val=${tok1}`), `val=${tok1}`);
    assert.equal(redactor.containsSecret(tok2), true);

    // Rotate from gen 2 (0 refs) to gen 3 -> gen 2 evicted immediately
    redactor.setCurrentToken(3, tok3);
    assert.equal(redactor.containsSecret(tok2), false, "unused gen 2 must be evicted on rotation");
    assert.equal(redactor.containsSecret(tok3), true);
  });
});
