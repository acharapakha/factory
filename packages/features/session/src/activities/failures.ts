import { StorageError } from "@acharapakha/factory-platform-db";
import { ApplicationFailure } from "@temporalio/activity";

/** Ends the call for good. The workflow doesn't repeat it. */
export function refuse(code: string, message: string): never {
  throw ApplicationFailure.nonRetryable(message, code);
}

/** Storage says which of its errors are final. Anything else, a lost connection for example, is repeated by the workflow. */
export async function final<T>(call: Promise<T>): Promise<T> {
  try {
    return await call;
  } catch (error) {
    if (error instanceof StorageError && error.final) refuse(error.code, error.message);
    throw error;
  }
}
