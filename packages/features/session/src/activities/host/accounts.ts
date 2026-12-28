import { readFile, stat } from "node:fs/promises";
import { EXACT_LIMITS, MIN_VALUE_BYTES } from "@acharapakha/factory-platform/scan";

export function validAddress(value: string) {
  return (
    typeof value === "string" &&
    value.length >= MIN_VALUE_BYTES &&
    value.length <= EXACT_LIMITS.maxValueBytes &&
    /^[A-Za-z0-9][A-Za-z0-9.!#$%&*+/?^_`{|}~'-]*@[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$/.test(value)
  );
}

/** `scanExact` takes a limited number of values, and the other private values need room too. */
const MAX_ADDRESSES = 16;

/**
 * The account addresses that the scans look for, from lines like `claude: you@example.com`. They are an extra
 * protection and never a condition: a file that is missing, or a line in another form, only means one address less.
 */
export async function readAccountEmails(file: string): Promise<readonly string[]> {
  try {
    const info = await stat(file);
    if (!info.isFile() || info.size > 4096) return [];
    const lines = (await readFile(file, "latin1")).split("\n");
    const addresses = lines.map((line) => line.replace(/^(claude|codex|agy): /, "")).filter(validAddress);
    return [...new Set(addresses)].slice(0, MAX_ADDRESSES);
  } catch {
    return [];
  }
}
