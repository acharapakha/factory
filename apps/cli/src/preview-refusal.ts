import { reasonText } from "@acharapakha/factory-contracts/words";

/** Says why the tracker's ticket can't be shown before a start. */
export function ticketPreviewRefusal(code: string): string {
  return ["rate_limited", "timeout", "unavailable", "ambiguous_uncertain"].includes(code)
    ? "The tracker gave no answer. Nothing was started."
    : reasonText(code);
}
