// Hand-written pure format functions (spec §6.5); stands in for contracts/src/formats.ts.
export const dateTime = (s) => typeof s === "string" && !Number.isNaN(Date.parse(s));
export default { "date-time": dateTime };
