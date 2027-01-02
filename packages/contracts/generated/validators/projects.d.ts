import type { ErrorObject } from "ajv";
import type { Capabilities } from "../types/projects/Capabilities.ts";
import type { ChangeProjectCommand } from "../types/projects/ChangeProjectCommand.ts";
import type { CreateProjectRequest } from "../types/projects/CreateProjectRequest.ts";
import type { EnvironmentBuildStatus } from "../types/projects/EnvironmentBuildStatus.ts";
import type { InstanceProjectState } from "../types/projects/InstanceProjectState.ts";
import type { InstanceProjects } from "../types/projects/InstanceProjects.ts";
import type { NonProjectOperationId } from "../types/projects/NonProjectOperationId.ts";
import type { ProjectCapabilities } from "../types/projects/ProjectCapabilities.ts";
import type { ProjectCreated } from "../types/projects/ProjectCreated.ts";
import type { ProjectLifecycleCommand } from "../types/projects/ProjectLifecycleCommand.ts";
import type { ProjectName } from "../types/projects/ProjectName.ts";
import type { ProjectNetworkHosts } from "../types/projects/ProjectNetworkHosts.ts";
import type { ProjectOperationId } from "../types/projects/ProjectOperationId.ts";
import type { ProjectRepository } from "../types/projects/ProjectRepository.ts";
import type { ProjectRequestProblemCode } from "../types/projects/ProjectRequestProblemCode.ts";
import type { ProjectTeamMatch } from "../types/projects/ProjectTeamMatch.ts";
import type { ProjectTeamName } from "../types/projects/ProjectTeamName.ts";
import type { RequestProjectInput } from "../types/projects/RequestProjectInput.ts";
import type { RequestProjectResult } from "../types/projects/RequestProjectResult.ts";
import type { SwitchProjectPlaceInput } from "../types/projects/SwitchProjectPlaceInput.ts";
import type { SwitchProjectPlaceResult } from "../types/projects/SwitchProjectPlaceResult.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateCapabilities: Validator<Capabilities>;
export declare const validateChangeProjectCommand: Validator<ChangeProjectCommand>;
export declare const validateCreateProjectRequest: Validator<CreateProjectRequest>;
export declare const validateEnvironmentBuildStatus: Validator<EnvironmentBuildStatus>;
export declare const validateInstanceProjectState: Validator<InstanceProjectState>;
export declare const validateInstanceProjects: Validator<InstanceProjects>;
export declare const validateNonProjectOperationId: Validator<NonProjectOperationId>;
export declare const validateProjectCapabilities: Validator<ProjectCapabilities>;
export declare const validateProjectCreated: Validator<ProjectCreated>;
export declare const validateProjectLifecycleCommand: Validator<ProjectLifecycleCommand>;
export declare const validateProjectName: Validator<ProjectName>;
export declare const validateProjectNetworkHosts: Validator<ProjectNetworkHosts>;
export declare const validateProjectOperationId: Validator<ProjectOperationId>;
export declare const validateProjectRepository: Validator<ProjectRepository>;
export declare const validateProjectRequestProblemCode: Validator<ProjectRequestProblemCode>;
export declare const validateProjectTeamMatch: Validator<ProjectTeamMatch>;
export declare const validateProjectTeamName: Validator<ProjectTeamName>;
export declare const validateRequestProjectInput: Validator<RequestProjectInput>;
export declare const validateRequestProjectResult: Validator<RequestProjectResult>;
export declare const validateSwitchProjectPlaceInput: Validator<SwitchProjectPlaceInput>;
export declare const validateSwitchProjectPlaceResult: Validator<SwitchProjectPlaceResult>;
