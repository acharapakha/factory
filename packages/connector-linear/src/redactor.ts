// Secret credential contract (local to connector-linear; never imported from another port)
// and request-scoped credential detector covering raw, base64, base64url, hex and Basic forms.

export interface LinearCredential {
  reveal(): Uint8Array;
  revealText(): string;
}

export interface SecretRedactor {
  setClientSecret(clientId: string, bytes: Uint8Array, text: string): void;
  setCurrentToken(generation: number, token: string): void;
  retainToken(generation: number): () => void;
  containsSecret(text: string): boolean;
}

function byteForms(bytes: Uint8Array): string[] {
  if (bytes.byteLength === 0) return [];
  const buf = Buffer.from(bytes);
  const hex = buf.toString("hex");
  const dec = [...bytes].map(String);
  return [
    buf.toString("utf8"),
    hex,
    hex.toUpperCase(),
    buf.toString("base64"),
    buf.toString("base64url"),
    dec.join(", "),
    dec.join(","),
  ].filter(Boolean);
}

function textForms(secret: string): string[] {
  return secret.length === 0 ? [] : [secret, ...byteForms(Buffer.from(secret, "utf8"))];
}

/** Creates an instance-scoped credential detector with bounded retention for rotating credentials. */
export function createSecretRedactor(): SecretRedactor {
  const secrets = new Map<number, readonly string[]>();
  const tokens = new Map<number, { readonly forms: readonly string[]; readonly secretGen: number; refs: number }>();
  let currentSecretGen = 0;
  let currentTokenGen: number | null = null;
  let forms: string[] = [];

  const sync = (): void => {
    const liveSecrets = new Set<number>(currentSecretGen > 0 ? [currentSecretGen] : []);
    for (const [gen, entry] of tokens) {
      if (gen !== currentTokenGen && entry.refs <= 0) tokens.delete(gen);
      else if (entry.secretGen > 0) liveSecrets.add(entry.secretGen);
    }
    for (const gen of secrets.keys()) {
      if (!liveSecrets.has(gen)) secrets.delete(gen);
    }
    forms = [...new Set([...[...secrets.values()].flat(), ...[...tokens.values()].flatMap((e) => e.forms)])];
  };

  return {
    setClientSecret(clientId: string, bytes: Uint8Array, text: string): void {
      const next = [...byteForms(bytes), ...textForms(text), ...(text ? textForms(`${clientId}:${text}`) : [])];
      secrets.set(++currentSecretGen, next);
      sync();
    },
    setCurrentToken(generation: number, token: string): void {
      currentTokenGen = generation;
      if (token.length > 0) {
        tokens.set(generation, {
          forms: textForms(token),
          secretGen: currentSecretGen,
          refs: tokens.get(generation)?.refs ?? 0,
        });
      }
      sync();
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
        if (entry.refs <= 0 && generation !== currentTokenGen) sync();
      };
    },
    containsSecret(text: string): boolean {
      return forms.some((form) => text.includes(form));
    },
  };
}
