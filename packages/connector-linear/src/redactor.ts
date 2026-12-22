// Secret credential contract (local to connector-linear; never imported from another port)
// and exact-value secret redactor covering raw, base64, base64url, hex, Basic-auth and Bearer forms.

/**
 * Local credential interface for Linear secrets (client secret, webhook secret).
 * Structurally compatible with redacting secret wrappers passed by app composition;
 * reveal only at the exact point of use.
 */
export interface LinearCredential {
  reveal(): Uint8Array;
  revealText(): string;
}

export interface SecretRedactor {
  registerText(secret: string): void;
  registerBytes(bytes: Uint8Array): void;
  registerBasicPair(clientId: string, clientSecret: string): void;
  redact(text: string): string;
}

const REDACTED = "[redacted]";
const MIN_SECRET_LENGTH = 4;
const AUTH_HEADER_PATTERN = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}/gi;

function derivedForms(bytes: Uint8Array): string[] {
  if (bytes.byteLength === 0) return [];
  const buf = Buffer.from(bytes);
  const decimals = [...bytes].map(String);
  return [
    buf.toString("utf8"),
    buf.toString("hex"),
    buf.toString("hex").toUpperCase(),
    buf.toString("base64"),
    buf.toString("base64url"),
    decimals.join(", "),
    decimals.join(","),
  ].filter((form) => form.length >= MIN_SECRET_LENGTH);
}

/** Creates an instance-scoped secret redactor that strips registered values and auth headers. */
export function createSecretRedactor(): SecretRedactor {
  const forms = new Set<string>();
  let sortedForms: string[] = [];

  const add = (entries: readonly string[]): void => {
    let changed = false;
    for (const entry of entries) {
      if (entry.length >= MIN_SECRET_LENGTH && !forms.has(entry)) {
        forms.add(entry);
        changed = true;
      }
    }
    if (changed) {
      // Longest first so partial substrings never leave fragments behind.
      sortedForms = [...forms].sort((a, b) => b.length - a.length);
    }
  };

  return {
    registerText(secret: string): void {
      if (secret.length === 0) return;
      add([secret, ...derivedForms(Buffer.from(secret, "utf8"))]);
    },
    registerBytes(bytes: Uint8Array): void {
      if (bytes.byteLength === 0) return;
      add(derivedForms(bytes));
    },
    registerBasicPair(clientId: string, clientSecret: string): void {
      if (clientSecret.length === 0) return;
      const pair = `${clientId}:${clientSecret}`;
      add([pair, ...derivedForms(Buffer.from(pair, "utf8"))]);
    },
    redact(text: string): string {
      let out = text.replace(AUTH_HEADER_PATTERN, `$1 ${REDACTED}`);
      for (const form of sortedForms) {
        if (out.includes(form)) {
          out = out.split(form).join(REDACTED);
        }
      }
      return out;
    },
  };
}
