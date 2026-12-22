const { random } = Math;

export function roll(): number {
  return Math.random() + Math["random"]() + random();
}
