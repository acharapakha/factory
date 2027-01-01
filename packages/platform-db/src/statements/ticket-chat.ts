import { type TicketChat, validateTicketChat } from "@acharapakha/factory-contracts";
import { counter } from "./core.ts";
import { declare } from "./declare.ts";

export type ChatTurn = TicketChat["turns"][number];
export interface ChatSession {
  provider: string;
  model: string;
  binding: string;
  continuation: string;
  digests: Record<string, string>;
}
export const history = declare<[string], { turn: ChatTurn; session: ChatSession | null }>(
  "callback",
  `select project_id,turn,deadline<=floor(extract(epoch from clock_timestamp())*1000) as expired,
 case when sequence=max(sequence) over () then session end as session
 from public.ticket_chat_turns where ticket=$1 order by sequence`,
  ({ project_id, turn, expired, session }) => {
    const row = {
      projectId: project_id,
      itemId: "chat",
      state: "idle",
      turns: [turn],
      pricedUsd: null,
    };
    if (!validateTicketChat(row) || !row.turns[0]) throw new Error("Invalid stored question");
    const entry: ChatTurn = row.turns[0];
    if (!entry.answer && !entry.failure && expired) entry.failure = "The agent did not answer within 30 seconds.";
    return { turn: entry, session: session as ChatSession | null };
  },
);
export const insert = declare<[string, string, number, string, number, string], void>(
  "callback",
  "insert into public.ticket_chat_turns values ($1,$2,$3,$4,$5,$6,'null'::jsonb)",
  () => {},
);
/** Gives how long the answer took. */
export const finish = declare<[string, string, string, string], number>(
  "callback",
  `update public.ticket_chat_turns set turn=turn || $3::jsonb, session=$4 where ticket=$1 and command_key=$2
 and turn->>'answer' is null and turn->>'failure' is null
 and deadline>floor(extract(epoch from clock_timestamp())*1000)
 returning greatest(0,floor(extract(epoch from clock_timestamp()-(turn->>'at')::timestamptz)*1000)::bigint) as ms`,
  ({ ms }) => counter(ms),
);
