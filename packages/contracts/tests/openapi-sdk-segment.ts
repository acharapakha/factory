import type { createClient as factoryClient } from "@acharapakha/factory-contracts/sdk";

// The OpenAPI test resolves this entry to the SDK generated for this variant.
export const createClient: typeof factoryClient = () => {
  throw new Error("OpenAPI SDK variant has not been generated");
};
