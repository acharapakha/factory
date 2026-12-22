/**
 * The disposition a stored command receipt holds: the states of the command receipt machine that a durably accepted command can be in. The other states (received, checking, rejected, conflict, replayed) are outcomes of one request and are never stored on a receipt; a matching retry returns the stored receipt.
 */
export type CommandDisposition = "accepted" | "applied" | "declined";
