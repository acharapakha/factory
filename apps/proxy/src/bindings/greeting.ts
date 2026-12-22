// Reads the server name from the first message of a TLS connection (RFC 8446 section 4.1.2, RFC 6066 section 3).

export type Greeting =
  | { readonly status: "incomplete" }
  | { readonly status: "refused" }
  | { readonly status: "read"; readonly serverName: string; readonly bytes: Buffer; readonly rest: Buffer };

const handshakeRecord = 22;
const clientHello = 1;
const serverNameExtension = 0;
const encryptedHelloExtension = 0xfe0d;
const maxRecord = 16_384;
/** Far above a real greeting, so an endless one can't fill the memory. */
const maxGreeting = 32_768;
const maxRecords = 16;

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

/** Keep the original records for forwarding and inspect each completed record once. */
export function greetingReader() {
  const bytes = Buffer.alloc(maxGreeting);
  const parts: Buffer[] = [];
  let used = 0;
  let at = 0;
  let length = 0;
  let wanted: number | undefined;

  return (chunk: Buffer): Greeting => {
    const copied = chunk.copy(bytes, used);
    used += copied;
    while (at + 5 <= used) {
      const size = bytes.readUInt16BE(at + 3);
      if (bytes[at] !== handshakeRecord || bytes[at + 1] !== 3 || size === 0 || size > maxRecord)
        return { status: "refused" };
      const end = at + 5 + size;
      if (end > used) break;
      parts.push(bytes.subarray(at + 5, end));
      at = end;
      length += size;
      if (wanted === undefined && length >= 4) {
        const header = Buffer.concat(parts, 4);
        if (header[0] !== clientHello) return { status: "refused" };
        wanted = 4 + header.readUIntBE(1, 3);
      }
      if (wanted !== undefined && length > wanted) return { status: "refused" };
      if (length === wanted) {
        try {
          const name = serverName(Buffer.concat(parts, length).subarray(4));
          return { status: "read", serverName: name, bytes: bytes.subarray(0, used), rest: chunk.subarray(copied) };
        } catch {
          return { status: "refused" };
        }
      }
      if (parts.length === maxRecords) return { status: "refused" };
    }
    return { status: used === maxGreeting ? "refused" : "incomplete" };
  };
}
