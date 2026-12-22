export function now(): unknown {
  return (() => 0).constructor("return 1")();
}
