import { alpha } from "@fixture/domain/alpha";
import { db } from "@fixture/platform-db";
import { sql } from "kysely";

export const activities = { alpha, db };

export const query = sql;
