import { alpha } from "@fixture/domain-alpha";
import { db } from "@fixture/platform-db";
import { parse } from "yaml/nonexistent";

export const activities = { alpha, db };

export const read = parse;
