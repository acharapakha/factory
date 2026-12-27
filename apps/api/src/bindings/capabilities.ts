import type {
  Capabilities,
  ClientPrincipal,
  ProjectCapabilities,
  ProjectOperationId,
  VersionsResponse,
} from "@acharapakha/factory-contracts";
import type { HttpOperation } from "@acharapakha/factory-contracts/operations";
import type { Binding } from "./http.ts";

type Project = Pick<ProjectCapabilities, "projectId" | "name"> & {
  readonly unavailable?: readonly ProjectOperationId[];
};
export type VisibleProjects = (caller: ClientPrincipal) => readonly Project[] | Promise<readonly Project[]>;

export function capabilityBindings(
  visibleProjects: VisibleProjects,
  versions: () => VersionsResponse,
  registered: readonly HttpOperation[],
): readonly Binding[] {
  return [
    [
      "GetCapabilities",
      async (caller): Promise<Capabilities> => ({
        versions: versions(),
        authorizedChoices: [...new Set((await visibleProjects(caller)).map(({ projectId }) => projectId))].sort(),
        operations: registered
          .filter(({ scope }) => scope !== "project")
          .map(({ operationId }) => operationId)
          .sort(),
      }),
    ],
    [
      "GetProjectCapabilities",
      async (caller, _input, { projectId }): Promise<ProjectCapabilities | undefined> => {
        const project = (await visibleProjects(caller)).find((choice) => choice.projectId === projectId);
        if (project) {
          return {
            projectId: project.projectId,
            name: project.name,
            versions: versions(),
            operations: registered
              .filter(({ scope }) => scope === "project")
              .map(({ operationId }) => operationId)
              .filter((id) => !project.unavailable?.includes(id))
              .sort(),
            channels: [],
          };
        }
      },
    ],
  ];
}
