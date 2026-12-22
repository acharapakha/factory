import type { ErrorObject } from "ajv";
import type { CreateProjectRequest } from "../types/projects/CreateProjectRequest.ts";
import type { ProjectCreated } from "../types/projects/ProjectCreated.ts";
import type { ProjectLifecycleCommand } from "../types/projects/ProjectLifecycleCommand.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateCreateProjectRequest: Validator<CreateProjectRequest>;
export declare const validateProjectCreated: Validator<ProjectCreated>;
export declare const validateProjectLifecycleCommand: Validator<ProjectLifecycleCommand>;
