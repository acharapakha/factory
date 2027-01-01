/**
 * The factory's own account of a short question, with a fixed verdict or error kind.
 */
export interface ShortQuestionOutcome {
  name: "lean_look" | "round_design" | "round_scope";
  outcome:
    | "yes"
    | "no"
    | "answered"
    | "interrupted"
    | "auth"
    | "transient"
    | "adapter_incompatible"
    | "fatal"
    | "timeout"
    | "aborted"
    | "output_limit"
    | "program_exit"
    | "provider_error"
    | "provider_unavailable"
    | "invalid_answer"
    | "no_answer"
    | "cleanup_failed"
    | "unexpected";
}
