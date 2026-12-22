import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { Ref } from "../common/Ref.ts";

/**
 * One piece of supporting evidence attached to a stored ledger entry: a citation, a retrieved URL, a pinned file line range, a command excerpt, a test outcome, or a stored project object reference.
 */
export type EvidenceItem =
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
      output?: Ref;
    }
  | {
      variant: "test";
      name: string;
      outcome: "passed" | "failed";
      report?: Ref;
    }
  | {
      variant: "object";
      ref: Ref;
    };
