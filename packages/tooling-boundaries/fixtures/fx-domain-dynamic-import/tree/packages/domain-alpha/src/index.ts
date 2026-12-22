const prefix = "node:";

export async function load(): Promise<unknown> {
  return import(prefix + "fs");
}
