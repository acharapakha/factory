export async function dynamic(): Promise<number> {
  const a = await import("@acharapakha/factory-domain-a");
  return a.total({ id: "y", total: 2 });
}
