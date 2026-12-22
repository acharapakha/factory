// The hand-written generic for this fixture's Content template (schemas/common/Content.schema.yaml),
// as the package's src/generics.ts is for its own templates.
export interface Content<T, S extends string> {
  value: T;
  sensitive: boolean;
  schemaId: S;
}
