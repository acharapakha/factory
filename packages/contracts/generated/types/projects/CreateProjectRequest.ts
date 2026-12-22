import type { Id } from "../common/Id.ts";

/**
 * Input to projects.create.v1: create an isolated project with its kind and optional initial settings reference.
 */
export interface CreateProjectRequest {
  name: string;
  kind: "ordinary" | "evaluation";
  initialSettingsRef?: Id;
}
