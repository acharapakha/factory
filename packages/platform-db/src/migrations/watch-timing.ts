import type { Expansion } from "../schema.ts";
import { attemptFields, execution, turnFields, turnKey } from "./runs.ts";
import { id, key, scoped } from "./scoped.ts";

const interval = { start_ms: "bigint", end_ms: "bigint", incomplete: "boolean" };
const clocks = ["(start_ms >= 0)", "(end_ms >= 0)", "(incomplete OR (end_ms >= start_ms))"];
export const watchTiming: Expansion = {
  tables: {
    turn_timing: scoped(
      "session",
      { ...attemptFields, ...turnFields, ...interval, tool_ms: "bigint", call_count: "bigint" },
      ["run_id", "generation", "attempt_id", "logical_turn_seq"],
      {
        references: { turns: turnKey },
        foreignKeys: [{ table: "attempts", columns: execution, target: execution }],
        checks: [...clocks, "(tool_ms >= 0)", "(call_count >= 0)", "(incomplete OR (tool_ms <= (end_ms - start_ms)))"],
      },
      ["incomplete"],
    ),
    work_intervals: scoped(
      "pipeline",
      {
        observation_key: "digest",
        item_id: id,
        traversal_id: id,
        kind: id,
        ...interval,
        ...attemptFields,
        logical_turn_seq: "bigint",
        request_id: id,
        operation_key: id,
        approval_id: id,
        step_id: id,
        poll: "bigint",
      },
      ["observation_key"],
      {
        references: { items_projection: key("item_id") },
        foreignKeys: [{ table: "attempts", columns: execution, target: execution }],
        indexes: [{ columns: key("item_id", "start_ms") }],
        nullable: [
          "run_id",
          "generation",
          "attempt_id",
          "logical_turn_seq",
          "request_id",
          "operation_key",
          "approval_id",
          "step_id",
          "poll",
        ],
        checks: [
          ...clocks,
          "(logical_turn_seq >= 0)",
          "(poll >= 0)",
          "((kind)::text = ANY (ARRAY['slot'::text, 'preparation'::text, 'run_turn'::text, 'approval'::text, 'ci_pending'::text, 'ci_missing'::text, 'ci_failed'::text, 'host_unavailable'::text]))",
          "((run_id IS NOT NULL) = ((kind)::text = ANY (ARRAY['slot'::text, 'preparation'::text, 'run_turn'::text])))",
          "((generation IS NULL) = (run_id IS NULL))",
          "((attempt_id IS NULL) = (run_id IS NULL))",
          "((request_id IS NOT NULL) = ((kind)::text = 'slot'::text))",
          "((logical_turn_seq IS NOT NULL) = ((kind)::text = 'run_turn'::text))",
          "((operation_key IS NOT NULL) = (run_id IS NULL))",
          "((approval_id IS NOT NULL) = (run_id IS NULL))",
          "((step_id IS NOT NULL) = ((run_id IS NULL) AND ((kind)::text <> 'approval'::text)))",
          "((poll IS NULL) = (step_id IS NULL))",
        ],
      },
      ["incomplete"],
    ),
  },
};
