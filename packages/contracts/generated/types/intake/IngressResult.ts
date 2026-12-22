import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * What the stateless ingress resolver decided: bound to one project, a project choice the caller must make (only projects the caller is authorized for), or unroutable (audited at machine scope; nothing is stored in any project). A project named inside content has no authority.
 */
export type IngressResult =
  | {
      variant: "bound";
      bindingRef: Id;
      projectId: ProjectId;
    }
  | {
      variant: "project_required";
      authorizedChoices: ProjectId[];
    }
  | {
      variant: "unroutable";
      auditRef: Id;
    };
