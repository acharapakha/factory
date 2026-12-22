export async function flow(name: string): Promise<unknown> {
  return import(`../activities/${name}.ts`);
}
