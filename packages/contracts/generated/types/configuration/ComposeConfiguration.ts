import type { Id } from "../common/Id.ts";

/**
 * Select repository defaults, checked enrollments, and profile revisions. Enrollment generations are compared against verified server records.
 */
export interface ComposeConfiguration {
  repos: {
    repoId: Id;
    codeHostInstanceId: Id;
    externalRepoId: Id;
    baseRef: string;
  }[];
  enrollments: {
    connectorInstanceId: Id;
    enrollmentGeneration: number;
  }[];
  profileImports: {
    profileId: Id;
    sourceRevision: number;
  }[];
}
