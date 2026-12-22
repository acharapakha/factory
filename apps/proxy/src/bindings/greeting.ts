// Reads the server name from the first message of a TLS connection (RFC 8446 section 4.1.2, RFC 6066 section 3).

export type Greeting =
  | { readonly status: "incomplete" }
  | { readonly status: "refused" }
  | { readonly status: "read"; readonly serverName: string };

const handshakeRecord = 22;
const clientHello = 1;
const serverNameExtension = 0;
const encryptedHelloExtension = 0xfe0d;
const maxRecord = 16_384;
/** Far above a real greeting, so an endless one can't fill the memory. */
export const maxGreeting = 32_768;

/** Reads fields in order. A field that is longer than the rest throws. */
function reader(bytes: Buffer) {
  let at = 0;
  const take = (length: number) => {
    if (at + length > bytes.length) throw new RangeError("field too long");
    at += length;
    return bytes.subarray(at - length, at);
  };
  const number = (size: number) => take(size).readUIntBE(0, size);
  return {
    number,
    take,
    /** A field with its length in front. */
    block: (size: number) => take(number(size)),
    done: () => at === bytes.length,
  };
}

/** The handshake message, joined from as many records as it takes. */
function message(bytes: Buffer): Buffer | undefined {
  const parts: Buffer[] = [];
  let length = 0;
  for (let at = 0; at + 5 <= bytes.length; ) {
    const size = bytes.readUInt16BE(at + 3);
    if (bytes[at] !== handshakeRecord || bytes[at + 1] !== 3 || size === 0 || size > maxRecord)
      throw new RangeError("not a TLS handshake");
    if (at + 5 + size > bytes.length) return undefined;
    parts.push(bytes.subarray(at + 5, at + 5 + size));
    length += size;
    at += 5 + size;
    if (length < 4) continue;
    const joined = Buffer.concat(parts);
    const wanted = 4 + joined.readUIntBE(1, 3);
    if (joined[0] !== clientHello || joined.length > wanted) throw new RangeError("not a client greeting");
    if (joined.length === wanted) return joined.subarray(4);
  }
  return undefined;
}

function serverName(hello: Buffer): string {
  const body = reader(hello);
  body.take(2 + 32); // version and random
  body.block(1); // session
  body.block(2); // ciphers
  body.block(1); // compression
  const extensions = reader(body.block(2));
  if (!body.done()) throw new RangeError("bytes after the extensions");
  let found: string | undefined;
  while (!extensions.done()) {
    const type = extensions.number(2);
    const content = extensions.block(2);
    // An encrypted greeting can name another host than the one in the open.
    if (type === encryptedHelloExtension) throw new RangeError("encrypted greeting");
    if (type !== serverNameExtension) continue;
    if (found !== undefined) throw new RangeError("two server names");
    const outer = reader(content);
    const names = reader(outer.block(2));
    if (names.number(1) !== 0) throw new RangeError("not a host name");
    found = names.block(2).toString("latin1").toLowerCase();
    if (!names.done() || !outer.done()) throw new RangeError("two server names");
  }
  if (found === undefined) throw new RangeError("no server name");
  return found;
}

export function readGreeting(bytes: Buffer): Greeting {
  try {
    const hello = message(bytes);
    if (hello) return { status: "read", serverName: serverName(hello) };
    return { status: bytes.length > maxGreeting ? "refused" : "incomplete" };
  } catch {
    return { status: "refused" };
  }
}
