// Secret credential contract (local to connector-linear; never imported from another port)
// and exact-value secret redactor covering raw, base64, base64url, hex, Basic-auth and Bearer forms.

export interface LinearCredential {
  reveal(): Uint8Array;
  revealText(): string;
}

export interface SecretRedactor {
  registerText(secret: string): void;
  registerBytes(bytes: Uint8Array): void;
  registerBasicPair(clientId: string, clientSecret: string): void;
  setClientSecret(clientId: string, bytes: Uint8Array, text: string): void;
  setCurrentToken(generation: number, token: string): void;
  retainToken(generation: number): () => void;
  containsSecret(text: string): boolean;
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

function textForms(secret: string): string[] {
  if (secret.length === 0) return [];
  return [secret, ...derivedForms(Buffer.from(secret, "utf8"))].filter((f) => f.length >= MIN_SECRET_LENGTH);
}

/** Creates an instance-scoped secret redactor with bounded retention for rotating tokens. */
export function createSecretRedactor(): SecretRedactor {
  const staticForms = new Set<string>();
  let clientSecretForms: string[] = [];
  const tokens = new Map<number, { readonly forms: string[]; refs: number }>();
  let currentGeneration: number | null = null;
  let sortedForms: string[] = [];

  const rebuild = (): void => {
    const all = new Set<string>(staticForms);
    for (const form of clientSecretForms) all.add(form);
    for (const entry of tokens.values()) {
      for (const form of entry.forms) all.add(form);
    }
    sortedForms = [...all].sort((a, b) => b.length - a.length);
  };

  const addStatic = (entries: readonly string[]): void => {
    let changed = false;
    for (const entry of entries) {
      if (entry.length >= MIN_SECRET_LENGTH && !staticForms.has(entry)) {
        staticForms.add(entry);
        changed = true;
      }
    }
    if (changed) rebuild();
  };

  return {
    registerText(secret: string): void {
      addStatic(textForms(secret));
    },
    registerBytes(bytes: Uint8Array): void {
      addStatic(derivedForms(bytes));
    },
    registerBasicPair(clientId: string, clientSecret: string): void {
      if (clientSecret.length === 0) return;
      addStatic(textForms(`${clientId}:${clientSecret}`));
    },
    setClientSecret(clientId: string, bytes: Uint8Array, text: string): void {
      const next = [...derivedForms(bytes), ...textForms(text)];
      if (text.length > 0) next.push(...textForms(`${clientId}:${text}`));
      clientSecretForms = next;
      rebuild();
    },
    setCurrentToken(generation: number, token: string): void {
      currentGeneration = generation;
      if (token.length > 0) {
        const existing = tokens.get(generation);
        tokens.set(generation, { forms: textForms(token), refs: existing?.refs ?? 0 });
      }
      for (const [gen, entry] of tokens) {
        if (gen !== currentGeneration && entry.refs <= 0) tokens.delete(gen);
      }
      rebuild();
    },
    retainToken(generation: number): () => void {
      const entry = tokens.get(generation);
      if (entry === undefined) return () => {};
      entry.refs += 1;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        entry.refs -= 1;
        if (entry.refs <= 0 && generation !== currentGeneration) {
          tokens.delete(generation);
          rebuild();
        }
      };
    },
    containsSecret(text: string): boolean {
      return sortedForms.some((form) => text.includes(form));
    },
    redact(text: string): string {
      let out = text.replace(AUTH_HEADER_PATTERN, `$1 ${REDACTED}`);
      for (const form of sortedForms) {
        if (out.includes(form)) out = out.split(form).join(REDACTED);
      }
      return out;
    },
  };
}
