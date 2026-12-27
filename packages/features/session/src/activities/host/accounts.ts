import { err, ok } from "@acharapakha/factory-contracts/kernel";
import { EXACT_LIMITS, MIN_VALUE_BYTES } from "@acharapakha/factory-platform/scan";

export function validAddress(value: string) {
  return (
    typeof value === "string" &&
    value.length >= MIN_VALUE_BYTES &&
    value.length <= EXACT_LIMITS.maxValueBytes &&
    /^[A-Za-z0-9][A-Za-z0-9.!#$%&*+/?^_`{|}~'-]*@[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$/.test(value)
  );
}

/** Read the private file as latin1 so that every byte is checked. Never quote a line in an error. */
export function parseAccountEmails(text: string, required: readonly string[] = ["claude"]) {
  const invalid = () =>
    err(
      `must hold one e-mail address per provider (at least ${MIN_VALUE_BYTES} bytes each). Use a plain address for Claude alone or label each line with the provider name, a colon and a space.`,
    );
  if (text.length > 4096) return invalid();
  const lines = text.replace(/\n$/, "").split("\n");
  const addresses = new Map<string, string>();
  for (const line of lines) {
    const labeled = /^(claude|codex|agy): (.+)$/.exec(line);
    if (!labeled && (lines.length !== 1 || /^[a-z]+:/i.test(line))) return invalid();
    const provider = labeled?.[1] ?? "claude";
    const address = labeled?.[2] ?? line;
    if (addresses.has(provider) || !validAddress(address)) return invalid();
    addresses.set(provider, address);
  }
  if (required.some((provider) => !addresses.has(provider))) return invalid();
  return ok([...addresses.values()]);
}
