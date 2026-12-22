import type { Content } from "../../../src/generics.ts";
import type { Id } from "../common/Id.ts";
import type { ProblemCode } from "../common/ProblemCode.ts";
import type { Text } from "../common/Text.ts";

/**
 * A business error, served as application/problem+json (RFC 9457) and major-versioned with this family. Its type, title, status, code, retryable and correlationId members mean what they mean in the frozen BootstrapProblem, whose open code takes every ProblemCode, so a client of any age reads that core (decodeProblemCore in src/problems.ts). Text that may hold user data travels only in message, as labelled Content.
 */
export interface Problem {
  /**
   * urn:factory:problem:<code>.
   */
  type: string;
  /**
   * A short summary of the code; the same for every occurrence (RFC 9457 §3.1.3).
   */
  title: string;
  /**
   * The HTTP status the code maps to, and the status of the response that carries it.
   */
  status: number;
  code: ProblemCode;
  retryable: boolean;
  correlationId: Id;
  message?: Content<Text, "urn:factory:common:Text:1">;
  currentRevision?: Id;
  retryAfterMs?: number;
  /**
   * What the caller may do next.
   */
  recovery?: {
    kind: string;
    permittedAction?: string;
    reference?: Id;
  };
}
