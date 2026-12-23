import type { ShipSource } from "./types.ts";

/** Where the change names its ticket. An operation from before the search was made can't say it. */
export const ticketNamed = ({ published }: Pick<ShipSource, "published">): readonly string[] =>
  published?.ticketNamed.map(({ place, name }) => `${place}: ${name}`) ?? ["not searched"];
