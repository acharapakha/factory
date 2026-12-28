// What decides who may approve, as the service reads it at its start. All of it comes from the project file.
import { formats, type ProjectId, validateProjectId } from "@acharapakha/factory-contracts";
import { criticalPathsIn } from "@acharapakha/factory-features/projects/api";
import { StartError } from "./database.ts";
import { readApprovalCode } from "./step-up.ts";

/**
 * Whether the owner confirms a merge with a code. Only `FACTORY_APPROVAL_CODE` decides that, so a lost file never turns
 * the code off. Without it a code is needed. When it says so itself, the code must be ready before anything starts.
 */
export async function approvalNeedsCode(env: NodeJS.ProcessEnv, host: string): Promise<boolean> {
  const setting = env.FACTORY_APPROVAL_CODE;
  if (setting === undefined) return true;
  if (setting === "false") {
    // A name, also localhost, can lead to any address.
    if (host !== "127.0.0.1" && host !== "::1")
      throw new StartError("Without an approval code FACTORY_API_HOST must be 127.0.0.1 or ::1");
    return false;
  }
  if (setting !== "true") throw new StartError("FACTORY_APPROVAL_CODE must be true or false");
  if (!(await readApprovalCode(env).catch(() => null)))
    throw new StartError(
      "The approval code is required, but it is not set up or its file can't be used. Set it up with stepup enroll, " +
        "or write approvalCode: false into the project file and start again",
    );
  return true;
}

/**
 * The project in which a program with its own login may approve what leaves the owner nothing to decide. None unless
 * `FACTORY_PASSTHROUGH` names one, because the switch stands in the file of one project. Together with a code it is
 * refused, because a line in a file would then replace the code.
 */
export function programsMayApprove(env: NodeJS.ProcessEnv, needsCode: boolean): ProjectId | undefined {
  const setting = env.FACTORY_PASSTHROUGH ?? "false";
  if (setting === "false") return undefined;
  if (!validateProjectId(setting) || !formats.uuid(setting))
    throw new StartError("FACTORY_PASSTHROUGH must be false or the ID of the project");
  if (needsCode)
    throw new StartError(
      "Programs can't approve while each approval needs a code: passthrough needs approvalCode: false",
    );
  return setting;
}

/**
 * The paths that the project of `FACTORY_PASSTHROUGH` calls critical now. The worker reads the same list. A program's
 * answer is refused here when it leaves one out, because the worker would refuse to ship under it later.
 */
export function criticalPathsNow(env: NodeJS.ProcessEnv): readonly string[] {
  try {
    return criticalPathsIn(env.FACTORY_CRITICAL_PATHS);
  } catch (error) {
    throw new StartError(error instanceof Error ? error.message : String(error));
  }
}
