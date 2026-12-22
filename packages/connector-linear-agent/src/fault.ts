import type { WorkSourceError, WorkSourceResult } from "@acharapakha/factory-ports/work-source";

/** Carries a typed port error from any depth to `attempt`. */
export class Fault extends Error {
  readonly error: WorkSourceError;
  constructor(error: WorkSourceError) {
    super(error.kind);
    this.error = error;
  }
}

export const malformed = (reason: string) => new Fault({ kind: "malformed_payload", reason });
export const invalid = (field: string, reason: string) => new Fault({ kind: "invalid_input", field, reason });
export const unsupported = (capability: string, reason: string) =>
  new Fault({ kind: "unsupported", capability, reason });

export const notFound = (resource: "issue" | "team", id: string) => new Fault({ kind: "not_found", resource, id });

export async function attempt<T>(work: () => Promise<T>): Promise<WorkSourceResult<T>> {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    if (error instanceof Fault) return { ok: false, error: error.error };
    throw error;
  }
}
