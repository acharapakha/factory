// The program's output: one JSON object per line. What a line means is the connector's to say.

import { createReadStream } from "node:fs";
import { OutputProblem } from "./problem.ts";

const FRAME_BYTES = 16 * 1024 * 1024;
const TURN_BYTES = 256 * 1024 * 1024;

export type Fields = Readonly<Record<string, unknown>>;

export const isFields = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export interface Usage {
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly cachedTokens?: number;
  readonly cacheWriteTokens?: number;
}

const UNKNOWN = "unknown_frame";
export const unknown = () => new OutputProblem("adapter_incompatible", UNKNOWN);

const NAME = /^[A-Za-z0-9_]{1,64}$/;
/** The longest reason that a lost turn can carry. */
const REASON_LENGTH = 64;

/** The object on a line. */
export function parseLine(line: string): Fields {
  let fields: unknown;
  try {
    fields = JSON.parse(line);
  } catch {
    throw unknown();
  }
  if (!isFields(fields)) throw unknown();
  return fields;
}

/** Reads a line, and names it by its `types` when it is unknown. Nothing else of a line may reach a stored reason. */
export function readNamed<T>(types: readonly unknown[], read: () => T): T {
  try {
    return read();
  } catch (error) {
    if (!(error instanceof OutputProblem) || error.reason !== UNKNOWN) throw error;
    const names: string[] = [];
    for (const type of types) {
      if (typeof type !== "string" || !NAME.test(type)) break;
      names.push(type.toLowerCase());
    }
    throw new OutputProblem("adapter_incompatible", [UNKNOWN, ...names].join("_").slice(0, REASON_LENGTH));
  }
}

export function text(fields: Fields, name: string): string {
  const value = fields[name];
  if (typeof value !== "string" || value === "") throw unknown();
  return value;
}

export function count(fields: Fields, name: string): number | undefined {
  const value = fields[name];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw unknown();
  return value;
}

/** Cuts the output into lines, whatever the pipe's chunks are. A line is decoded once it is whole. */
export async function* readLines(output: AsyncIterable<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const decode = (parts: readonly Uint8Array[]): string => {
    try {
      return decoder.decode(Buffer.concat(parts));
    } catch {
      throw new OutputProblem("adapter_incompatible", "output_not_utf8");
    }
  };
  let parts: Uint8Array[] = [];
  let held = 0;
  let total = 0;
  for await (const chunk of output) {
    total += chunk.length;
    if (total > TURN_BYTES) throw new OutputProblem("fatal", "turn_too_large");
    let from = 0;
    for (let end = chunk.indexOf(0x0a); end >= 0; end = chunk.indexOf(0x0a, from)) {
      if (held + end - from > FRAME_BYTES) throw new OutputProblem("fatal", "frame_too_large");
      parts.push(chunk.subarray(from, end));
      const line = decode(parts);
      parts = [];
      held = 0;
      from = end + 1;
      if (line !== "") yield line;
    }
    parts.push(chunk.subarray(from));
    held += chunk.length - from;
    if (held > FRAME_BYTES) throw new OutputProblem("fatal", "frame_too_large");
  }
  if (held > 0) throw new OutputProblem("transient", "output_cut_off");
}

/** Reads a native JSONL record without depending on the program's lifetime or the spelling of its rows. */
export async function* readRecord(path: string, offset = 0): AsyncGenerator<Fields> {
  try {
    for await (const line of readLines(createReadStream(path, { start: offset }))) {
      try {
        yield parseLine(line);
      } catch {
        // An interrupted row can precede a later complete measurement.
      }
    }
  } catch (error) {
    if (!(error instanceof OutputProblem && error.reason === "output_cut_off")) throw error;
  }
}
