import type { Id } from "../common/Id.ts";
import type { InputRef } from "../common/InputRef.ts";
import type { Instant } from "../common/Instant.ts";

/**
 * One piece of supporting evidence attached to a record_evidence tool call, referencing stored project objects by InputRef so the host resolves projectId and labels itself.
 */
export type RecordEvidenceItem =
  | {
      variant: "citation";
      citationId: Id;
      quote?: string;
    }
  | {
      variant: "url";
      url: string;
      retrievedAt: Instant;
      quote?: string;
    }
  | {
      variant: "file";
      repo: string;
      commit: string;
      path: string;
      startLine: number;
      endLine: number;
    }
  | {
      variant: "command";
      command: string;
      exitCode: number;
      excerpt: string;
      output?: InputRef;
    }
  | {
      variant: "test";
      name: string;
      outcome: "passed" | "failed";
      report?: InputRef;
    }
  | {
      variant: "object";
      ref: InputRef;
    };
