import type { Id } from "../common/Id.ts";
import type { ProjectName } from "../projects/ProjectName.ts";

/**
 * Input to projects.create.v1: create an isolated project with its kind and optional initial settings reference. requestId is the key that keeps a repeated request one request. In a command envelope it matches commandId (rule command-id-bound).
 */
export interface CreateProjectRequest {
  requestId: Id;
  name: ProjectName;
  kind: "ordinary" | "evaluation";
  initialSettingsRef?: Id;
}
