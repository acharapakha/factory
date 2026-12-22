import { get } from "../../../../platform-db/src/http.ts";

export async function flow(): Promise<number> {
  return get("https://example.invalid/");
}
