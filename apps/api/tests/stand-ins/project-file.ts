import { mock } from "bun:test";
import * as fs from "node:fs/promises";
import { fixtureCleanups } from "../fixtures/folder.ts";

export function shortReads(path: string) {
  const seen = { bytes: 0, wholeReads: 0, opened: 0, closed: 0 };
  const original = { open: fs.open, readFile: fs.readFile };
  mock.module("node:fs/promises", () => ({
    async open(...args: Parameters<typeof fs.open>) {
      if (args[0] !== path) return original.open(...args);
      const content = await original.readFile(path);
      let at = 0;
      seen.opened++;
      return {
        async read(buffer: Uint8Array, offset: number, length: number, position: number | null = null) {
          const from = position ?? at;
          const part = content.subarray(from, from + Math.min(length, 4096));
          buffer.set(part, offset);
          if (position === null) at += part.length;
          seen.bytes += part.length;
          return { bytesRead: part.length, buffer };
        },
        async readFile() {
          seen.wholeReads++;
          return content;
        },
        async close() {
          seen.closed++;
        },
      };
    },
    async readFile(...args: Parameters<typeof fs.readFile>) {
      if (args[0] === path) seen.wholeReads++;
      return original.readFile(...args);
    },
  }));
  fixtureCleanups.push(() => {
    mock.module("node:fs/promises", () => original);
  });
  return () => {
    const report = { ...seen };
    Object.assign(seen, { bytes: 0, wholeReads: 0, opened: 0, closed: 0 });
    return report;
  };
}
