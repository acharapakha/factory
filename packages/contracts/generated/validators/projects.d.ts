import type { ErrorObject } from "ajv";
import type { Capabilities } from "../types/projects/Capabilities.ts";
import type { CreateProjectRequest } from "../types/projects/CreateProjectRequest.ts";
import type { NonProjectOperationId } from "../types/projects/NonProjectOperationId.ts";
import type { ProjectCapabilities } from "../types/projects/ProjectCapabilities.ts";
import type { ProjectCreated } from "../types/projects/ProjectCreated.ts";
import type { ProjectLifecycleCommand } from "../types/projects/ProjectLifecycleCommand.ts";
import type { ProjectName } from "../types/projects/ProjectName.ts";
import type { ProjectOperationId } from "../types/projects/ProjectOperationId.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateCapabilities: Validator<Capabilities>;
export declare const validateCreateProjectRequest: Validator<CreateProjectRequest>;
export declare const validateNonProjectOperationId: Validator<NonProjectOperationId>;
export declare const validateProjectCapabilities: Validator<ProjectCapabilities>;
export declare const validateProjectCreated: Validator<ProjectCreated>;
export declare const validateProjectLifecycleCommand: Validator<ProjectLifecycleCommand>;
export declare const validateProjectName: Validator<ProjectName>;
export declare const validateProjectOperationId: Validator<ProjectOperationId>;
