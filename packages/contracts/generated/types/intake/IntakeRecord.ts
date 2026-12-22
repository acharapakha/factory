import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { Ref } from "../common/Ref.ts";
import type { SourceEvent } from "../intake/SourceEvent.ts";
import type { SourceObject } from "../intake/SourceObject.ts";

/**
 * One source object's intake before admission. Its event comes from the object's own connector instance (rule intake-source-bound in src/rules-work.ts). disposition is the intake-record machine's state; admittedItemId is present exactly when admitted, and rejectionRef records why a record is held, refused for depth or dismissed (rule intake-disposition). contentRef carries the content's project, labels and provenance.
 */
export interface IntakeRecord {
  intakeId: Id;
  sourceObject: SourceObject;
  sourceEvent: SourceEvent;
  bindingRef: Id;
  contentRef: Ref;
  proposedType?: string;
  disposition: "observed" | "held" | "refused_depth" | "admitting" | "admitted" | "dismissed";
  admittedItemId?: ItemId;
  rejectionRef?: Id;
}
