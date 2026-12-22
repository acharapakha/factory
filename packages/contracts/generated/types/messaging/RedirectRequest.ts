import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * The input of messaging.redirect.v1: apply the dead-addressee policy to one delivery. Its variant is the policy, one of the RedirectDisposition values; a redirect to the role names the eligible successor run.
 */
export type RedirectRequest =
  | {
      variant: "role";
      projectId: ProjectId;
      deliveryId: Id;
      deadRunId: RunId;
      successorRunId: RunId;
    }
  | {
      variant: "hold";
      projectId: ProjectId;
      deliveryId: Id;
      deadRunId: RunId;
    }
  | {
      variant: "bounce";
      projectId: ProjectId;
      deliveryId: Id;
      deadRunId: RunId;
    };
