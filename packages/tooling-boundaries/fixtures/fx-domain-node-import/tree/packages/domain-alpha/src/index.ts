import type { Client } from "@temporalio/client";
import { randomUUID } from "crypto";

export const id = (): string => randomUUID();
export type Handle = Client;
