import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * The input of recovery.ingestJournal.v1: drain buffered journal records for a project, or for one run of it.
 */
export interface IngestRequest {
  projectId: ProjectId;
  runId?: RunId;
}
