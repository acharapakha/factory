/**
 * A call to an approved user tool.
 */
export interface OwnToolInput {
  name: string;
  input: Readonly<Record<string, unknown>>;
}
