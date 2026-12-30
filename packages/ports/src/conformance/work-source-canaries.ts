import type { WorkSourceSecretCanaries } from "./work-source.ts";

const encode = (text: string): Uint8Array => new TextEncoder().encode(text);

export const CANARIES: WorkSourceSecretCanaries = {
  clientId: "factory-app-client-id",
  clientSecret: "ws-client-secret-canary-9a4e2b8c1d",
  webhookSecret: "ws-webhook-secret-canary-3f7c5a1e9b",
  accessToken: "ws-access-token-canary-6d2e8f4a0c",
  binarySecret: Uint8Array.from([
    0xca, 0xfe, 0xba, 0xbe, 0x00, 0xff, 0x42, 0x19, 0x87, 0x65, 0x11, 0x80, 0x7f, 0xd4, 0x3a,
  ]),
};

/** Every encoding in which `bytes` might leak into logs, errors or serialized objects. */
function forms(bytes: Uint8Array): string[] {
  const buffer = Buffer.from(bytes);
  const numbers = [...bytes].map(String);
  return [
    buffer.toString("utf8"),
    buffer.toString("hex"),
    buffer.toString("hex").toUpperCase(),
    buffer.toString("base64"),
    buffer.toString("base64url"),
    numbers.join(", "),
    numbers.join(","),
  ];
}

const BASIC_PAIR = `${CANARIES.clientId}:${CANARIES.clientSecret}`;
export const LEAKS = [
  ...forms(encode(CANARIES.clientSecret)),
  ...forms(encode(CANARIES.webhookSecret)),
  ...forms(encode(CANARIES.accessToken)),
  ...forms(encode(BASIC_PAIR)),
  ...forms(CANARIES.binarySecret),
].filter((form) => form.length >= 8);
