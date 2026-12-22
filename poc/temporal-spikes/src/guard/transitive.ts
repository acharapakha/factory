// A workflow file that imports pg only through another module.
import { count } from "./repo.ts";

export async function transitive(): Promise<number> {
  return count();
}
