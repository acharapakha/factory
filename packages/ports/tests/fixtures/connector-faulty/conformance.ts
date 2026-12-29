// A connector folder with one fault: its queue reports a cancelled dependency as closed.

import type { OpenWorkSource } from "@acharapakha/factory-ports/work-source/conformance";
import { openInMemoryWorkSource } from "../work-source-stub.ts";

export const open: OpenWorkSource = (canaries) =>
  openInMemoryWorkSource(canaries, { faults: ["queue_calls_cancelled_closed"] });
