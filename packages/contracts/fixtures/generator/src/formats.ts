// Test stand-in for the package's src/formats.ts (P03-T03): the generated validators of this fixture
// import it. Same shape: a predicate per §6.5 format name.
const formats: Readonly<Record<"date-time" | "uri" | "uuid", (value: string) => boolean>> = {
  "date-time": (value) => !Number.isNaN(Date.parse(value)),
  uri: (value) => URL.canParse(value),
  uuid: (value) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value),
};
export default formats;
