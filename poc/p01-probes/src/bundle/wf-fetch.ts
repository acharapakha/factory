import { save } from "./fetch-client.ts";
export async function leaky(): Promise<number> {
  return save({ a: 1 });
}
