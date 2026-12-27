#!/usr/bin/env node

import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { agentBinding } from "./index.ts";
import { toolServer } from "./tool-server.ts";
import { factoryRegistry } from "./verbs.ts";

const registry = factoryRegistry(agentBinding);
serveStdio(() => toolServer(registry));
