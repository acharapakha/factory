import { total } from "@acharapakha/factory-domain-a";
export async function wf(): Promise<number> {
  return total({ id: "w", total: 3 });
}
