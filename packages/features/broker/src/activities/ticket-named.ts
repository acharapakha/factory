import type { ShipSource } from "./types.ts";

/** The same facts before planning and from the operation the gate assesses. */
export function publicationFindings({ published }: Pick<ShipSource, "published">) {
  return {
    ticketNamed: published?.ticketNamed.map(({ place, name }) => `${place}: ${name}`) ?? ["not searched"],
    privatePaths:
      published?.privatePaths?.map(({ place, name }) =>
        name ? `Private path in ${place}: ${name}` : `Private path in ${place}`,
      ) ?? null,
  };
}
