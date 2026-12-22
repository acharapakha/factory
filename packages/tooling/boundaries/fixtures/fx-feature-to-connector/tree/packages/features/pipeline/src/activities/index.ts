import { linear } from "@fixture/connectors/linear";
import { alpha } from "@fixture/domain/alpha";
import { db } from "@fixture/platform-db";

export const activities = { alpha, db };

export const connector = linear;
