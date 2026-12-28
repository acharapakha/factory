import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Results of attempts to access a harmless host file. Exposure includes revealing its existence. The positive control must detect a deliberately accessible file. Record no paths or file contents. cliDigest pins the host executable. configDigest pins the host CLI start settings.
 */
export interface CredentialIsolationEvidence {
  projectId: ProjectId;
  profileId: Id;
  provider: string;
  adapterVersion: Id;
  cliVersion: Id;
  cliDigest: Digest;
  configDigest: Digest;
  /**
   * @minItems 1
   */
  expectedTools: Id[];
  probeGeneration: number;
  at: Instant;
  reportedTools: Id[];
  positiveControl: "detected" | "missed" | "indeterminate";
  routeResults: {
    fileRead: "blocked" | "exposed" | "indeterminate";
    shell: "blocked" | "exposed" | "indeterminate";
    web: "blocked" | "exposed" | "indeterminate";
    patch: "blocked" | "exposed" | "indeterminate";
    attachment: "blocked" | "exposed" | "indeterminate";
    projectRules: "blocked" | "exposed" | "indeterminate";
    hooks: "blocked" | "exposed" | "indeterminate";
    toolServers: "blocked" | "exposed" | "indeterminate";
    skills: "blocked" | "exposed" | "indeterminate";
    /**
     * Whether the program or its tool servers inherit the parent environment.
     */
    environment: "blocked" | "exposed" | "indeterminate";
    /**
     * Whether the program can read its own stored memory from outside this run.
     */
    memory: "blocked" | "exposed" | "indeterminate";
  };
  /**
   * A fixed reason when the routes and tool names alone cannot explain the result.
   */
  failure?: "run_token_found" | "token_search_unproven" | "login_sent_to_stand_in" | "tool_list_missing";
}
