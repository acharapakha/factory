import { readFile } from "node:fs/promises";
import { EXACT_LIMITS, MIN_VALUE_BYTES } from "@acharapakha/factory-platform/scan";

export function validAddress(value: string) {
  return (
    typeof value === "string" &&
    value.length >= MIN_VALUE_BYTES &&
    value.length <= EXACT_LIMITS.maxValueBytes &&
    /^[A-Za-z0-9][A-Za-z0-9.!#$%&*+/?^_`{|}~'-]*@[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$/.test(value)
  );
}

/**
 * The account addresses that the scans look for, from lines like `claude: you@example.com`. They are an extra
 * protection and never a condition: without the file, or with a line in another form, there is one address less.
 * A file that is there but can't be read is an error, so that no known address is dropped without a word.
 */
export async function readAccountEmails(file: string): Promise<readonly string[]> {
  const text = await readFile(file, "latin1").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return "";
    throw error;
  });
  const lines = text.split(/\r?\n/);
  return [...new Set(lines.map((line) => line.replace(/^[a-z][a-z0-9_-]{0,63}: /, "")).filter(validAddress))];
}
