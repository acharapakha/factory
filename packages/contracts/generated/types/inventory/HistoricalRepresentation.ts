import type { Id } from "../common/Id.ts";

/**
 * A retained representation of the retiring major and what keeps it readable: a historical reader, a tested pure conversion, or nothing yet (unread), which blocks retirement.
 */
export type HistoricalRepresentation =
  | {
      variant: "reader";
      schemaId: string;
      readerRef: Id;
    }
  | {
      variant: "conversion";
      schemaId: string;
      conversionRef: Id;
    }
  | {
      variant: "unread";
      schemaId: string;
    };
