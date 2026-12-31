#!/usr/bin/env node

import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { toolServer } from "./tool-server.ts";

export function serveTicketTools(env: NodeJS.ProcessEnv, local: NonNullable<Parameters<typeof toolServer>[3]>) {
  serveStdio(() => toolServer(env, undefined, undefined, local));
}

if (import.meta.main) serveStdio(() => toolServer());
