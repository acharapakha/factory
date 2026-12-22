import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";

/**
 * An immutable selection of repository defaults, checked connectors, and pinned profiles.
 */
export interface ProjectConfiguration {
  configId: Id;
  repos: {
    repoId: Id;
    codeHostInstanceId: Id;
    externalRepoId: Id;
    baseRef: string;
  }[];
  connectors: {
    port: "code-host" | "work-source" | "secret-store";
    connector: "connector-github" | "connector-linear" | "connector-secrets-file";
    slot: Id;
    requiredCapabilities: Id[];
    connectorInstanceId: Id;
    enrollmentGeneration: number;
    configDigest: Digest;
  }[];
  profileImports: {
    profileId: Id;
    sourceRevision: number;
  }[];
}
