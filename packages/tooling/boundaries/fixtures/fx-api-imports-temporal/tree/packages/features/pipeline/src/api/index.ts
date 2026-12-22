import { db } from "@fixture/platform-db";
import { Client } from "@temporalio/client";

export const api = { db };

export const client = Client;
