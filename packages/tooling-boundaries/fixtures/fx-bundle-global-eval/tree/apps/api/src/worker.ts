export function configure(source: string): unknown {
  return globalThis.eval(source);
}
