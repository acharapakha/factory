#!/usr/bin/env node

import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createTicketToolServer } from "./index.ts";
import { toolServer } from "./tool-server.ts";

export function serveTicketTools(env: NodeJS.ProcessEnv, local: Parameters<typeof createTicketToolServer>[1]) {
  serveStdio(() => createTicketToolServer(env, local));
}

if (import.meta.main) serveStdio(() => toolServer());
