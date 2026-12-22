import type { ErrorObject } from "ajv";
import type { CreateProjectRequest } from "../types/projects/CreateProjectRequest.ts";
import type { ProjectCreated } from "../types/projects/ProjectCreated.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateCreateProjectRequest: Validator<CreateProjectRequest>;
export declare const validateProjectCreated: Validator<ProjectCreated>;
