// One file, chosen by its name, is served from memory in short reads. Every other file is left alone.
import { afterEach, mock } from "bun:test";
import { writeFileSync } from "node:fs";
import * as fs from "node:fs/promises";
import { basename } from "node:path";

afterEach(() => {
  mock.restore();
});

const MOST = 4096;
const seen = { bytes: 0, wholeReads: 0, opened: 0, closed: 0 };
const chosen = (path: unknown) => typeof path === "string" && basename(path) === "short-reads.yaml";
const original = { open: fs.open, readFile: fs.readFile };

async function open(...args: Parameters<typeof fs.open>) {
  if (!chosen(args[0])) return original.open(...args);
  const content = await original.readFile(args[0]);
  let at = 0;
  seen.opened++;
  return {
    async read(buffer: Uint8Array, offset: number, length: number, position: number | null = null) {
      const from = position ?? at;
      const part = content.subarray(from, from + Math.min(length, MOST));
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
}

async function readFile(...args: Parameters<typeof fs.readFile>) {
  if (chosen(args[0])) seen.wholeReads++;
  return original.readFile(...args);
}

mock.module("node:fs/promises", { exports: { ...fs, open, readFile } });
process.on("exit", () => writeFileSync(process.env.READ_REPORT ?? "", JSON.stringify(seen)));
