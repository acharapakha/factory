import type { Expansion } from "../schema.ts";
import { id, key, scoped } from "./scoped.ts";

export const ticketChat: Expansion = {
  tables: {
    ticket_chat_turns: scoped(
      "human-desk",
      { ticket: id, sequence: "integer", command_key: "uuid", deadline: "bigint", turn: "jsonb", session: "jsonb" },
      ["ticket", "sequence"],
      {
        unique: [{ columns: key("command_key") }],
        foreignKeys: [{ table: "command_receipts", columns: key("command_key"), target: key("command_key") }],
      },
      ["turn", "session"],
    ),
  },
};
