// All names inline `type`: Node still loads helper.ts, and with it node:fs.
import { type Read } from "../../lib/helper.ts";

export type WorkSource = { readonly read: Read };
