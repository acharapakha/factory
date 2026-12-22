import { inspect } from "node:util";

export function credentialEncodings(bytes: Uint8Array): string[] {
  const data = Buffer.from(bytes);
  return [
    data.toString(),
    data.toString("hex"),
    data.toString("hex").toUpperCase(),
    data.toString("base64"),
    data.toString("base64url"),
    data.join(","),
    data.join(", "),
    inspect(data),
    JSON.stringify(new Uint8Array(data)),
  ];
}
