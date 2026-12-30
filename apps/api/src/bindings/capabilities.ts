import type {
  Capabilities,
  ClientPrincipal,
  ProjectCapabilities,
  VersionsResponse,
} from "@acharapakha/factory-contracts";
import type { HttpOperation } from "@acharapakha/factory-contracts/operations";
import { mayCall } from "./chat-login.ts";
import type { Binding } from "./http.ts";

type Project = Pick<ProjectCapabilities, "projectId" | "name"> & { archived?: boolean };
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
          .filter(({ scope, operationId }) => scope !== "project" && mayCall(caller, operationId))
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
            // Keep the published v1 capability list unchanged. Call the run report directly.
            operations: registered
              .filter(
                ({ scope, method, operationId }) =>
                  scope === "project" &&
                  operationId !== "GetItemRunSpend" &&
                  (!project.archived || method === "GET") &&
                  mayCall(caller, operationId),
              )
              .map(({ operationId }) => operationId)
              .sort(),
            channels: [],
          };
        }
      },
    ],
  ];
}
