import type { Expansion } from "../schema.ts";
import { id, key } from "./scoped.ts";

// The receipt names the actor. Only a verified owner channel gets a row alongside it.
const command = key("command_key");
export const commandChannels: Expansion = {
  tables: {
    command_channels: {
      scope: "tenant",
      columns: { project_id: "uuid", command_key: "uuid", channel: id },
      key: command,
      checks: ["((channel)::text = ANY (ARRAY['cli'::text, 'web'::text, 'macos'::text, 'ios'::text, 'api'::text]))"],
      foreignKeys: [{ table: "command_receipts", columns: command, target: command }],
      rights: [{ feature: "platform", insert: [...command, "channel"] }],
    },
  },
};
