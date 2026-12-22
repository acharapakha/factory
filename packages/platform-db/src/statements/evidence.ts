import {
  type Aggregate,
  type EvidenceBody,
  validateAggregate,
  validateContract,
  validateId,
} from "@acharapakha/factory-contracts";
import type { RecordEvidenceInput } from "@acharapakha/factory-contracts/digest";
import { counter } from "./core.ts";
import { declare } from "./declare.ts";

export const lockLabels = declare<[], number>("callback", "select public.lock_labels() as cursor_id", (row) =>
  counter(row.cursor_id),
);
export const raiseLabels = declare<[string], number>("callback", "select public.raise_labels($1) as cursor_id", (row) =>
  counter(row.cursor_id),
);
export const appendContent = declare<[string], string>(
  "callback",
  "select public.append_content($1) as outcome",
  (row) => {
    if (typeof row.outcome !== "string") throw new Error("Invalid append outcome");
    return row.outcome;
  },
);

interface LedgerRow {
  position: number;
  eventId: string;
  aggregate: Aggregate;
  body: EvidenceBody | RecordEvidenceInput;
}

export const ledgerPage = declare<[number, number], LedgerRow>(
  "callback",
  "select value from jsonb_array_elements(public.read_ledger($1,$2))",
  ({ value }) => {
    const row = value as LedgerRow & { schema: string };
    if (
      !Number.isSafeInteger(row.position) ||
      !validateId(row.eventId) ||
      !validateAggregate(row.aggregate) ||
      !["urn:factory:tools:RecordEvidenceInput:1", "urn:factory:evidence:EvidenceBody:1"].includes(row.schema) ||
      !validateContract(row.schema, row.body).ok
    )
      throw new Error("Invalid ledger row");
    return { position: row.position, eventId: row.eventId, aggregate: row.aggregate, body: row.body };
  },
);
