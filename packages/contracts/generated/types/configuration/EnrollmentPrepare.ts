import type { Id } from "../common/Id.ts";

/**
 * Prepare a candidate using one registered connector and a closed non-secret configuration.
 */
export interface EnrollmentPrepare {
  port: "code-host" | "work-source" | "secret-store";
  connector: "connector-github" | "connector-linear" | "connector-secrets-file";
  slot: Id;
  requiredCapabilities: Id[];
  config:
    | {
        variant: "connector-github";
        owner: string;
        repository: Id;
        baseRef: string;
        appId: string;
        installationId: string;
        apiOrigin?: "https://api.github.com";
        mergeMethod: "merge" | "squash" | "rebase";
        pocBranchPrefix?: string;
        pocGuardCheckName?: Id;
      }
    | {
        variant: "connector-linear";
        organizationId: Id;
        clientId: Id;
        /**
         * @minItems 1
         */
        allowedTeamIds: Id[];
        pollingFallback?: boolean;
      }
    | {
        variant: "connector-secrets-file";
        storeId: Id;
      };
}
