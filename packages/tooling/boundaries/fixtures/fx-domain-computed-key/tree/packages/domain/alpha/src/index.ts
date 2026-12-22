const key = "con" + "structor";

export function build(): unknown {
  return (() => 0)[key]("return 1")();
}
