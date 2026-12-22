export function later(): unknown {
  return global.setTimeout(() => 0, 1);
}
