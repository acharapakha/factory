import { alpha } from "@fixture/domain/alpha";
import { db } from "@fixture/platform-db";
import { Client } from "@temporalio/client";

export const activities = { alpha, db };

export const client = Client;
