import { inspect } from "node:util";

/** The part of a stored secret that this package reads. */
export interface Secret {
  revealText(): string;
}

/** Prints as a secret store's values do: a placeholder in strings, JSON and inspection. */
export class PrivateText implements Secret {
  readonly #text: string;
  constructor(text: string) {
    this.#text = text;
  }
  revealText() {
    return this.#text;
  }
  toString() {
    return "[secret]";
  }
  toJSON() {
    return "[secret]";
  }
  [inspect.custom]() {
    return "[secret]";
  }
}
