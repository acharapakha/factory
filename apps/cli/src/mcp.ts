#!/usr/bin/env node

import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { toolServer } from "./tool-server.ts";

serveStdio(() => toolServer());
