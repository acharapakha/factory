export function configure(body: string): unknown {
  return new globalThis.Function("options", body);
}
