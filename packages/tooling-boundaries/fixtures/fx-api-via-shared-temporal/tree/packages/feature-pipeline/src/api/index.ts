import { db } from "@fixture/platform-db";
import { Client } from "../shared/client.ts";

export const api = { db };

export const client = Client;
