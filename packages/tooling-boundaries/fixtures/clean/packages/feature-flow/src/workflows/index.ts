import { step } from "@fixture/domain-alpha";

export async function flow(at: number): Promise<number> {
  return step({ at });
}
