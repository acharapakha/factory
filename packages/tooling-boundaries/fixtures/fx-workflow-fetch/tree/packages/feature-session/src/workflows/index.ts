export async function ping(): Promise<number> {
  return (await fetch("https://example.invalid/")).status;
}
