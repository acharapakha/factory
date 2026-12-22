// Loads an emitted standalone validator export from a generated package root. Dev-only.

import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseId } from "./schemas.ts";

export async function loadEmittedValidator(root: string, schemaId: string): Promise<(value: unknown) => boolean> {
  const parsed = parseId(schemaId);
  if (parsed === undefined) throw new Error(`invalid schema ID ${schemaId}`);
  const exportName = `validate${parsed.name}`;
  const path = join(root, "generated", "validators", `${parsed.family}.js`);
  const mod: Readonly<Record<string, ((value: unknown) => boolean) | undefined>> = await import(
    pathToFileURL(path).href
  );
  const validate = mod[exportName];
  if (typeof validate !== "function") throw new Error(`missing emitted validator ${exportName} in ${path}`);
  return (value) => Boolean(validate(value));
}
