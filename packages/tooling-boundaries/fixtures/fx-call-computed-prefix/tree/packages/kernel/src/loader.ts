// A module under a constant package prefix, chosen at run time.
export async function load(part: string): Promise<unknown> {
  return import(`@temporalio/${part}`);
}
