// The live proofs in tests/ need the transactions that no package entry exports. This is their only way in.
export { openAdmin } from "../src/admin.ts";
export { openStore, TransactionError, type Tx } from "../src/bindings.ts";
