/** A list with one tracker, which opens what the test gives. */
export const oneTracker = <Open>(open: Open) => [{ id: "connector-linear", title: "Linear", connect: () => open }];
/** For a test that reads no ticket. An unexpected read fails. */
export const unusedTracker = oneTracker(() => {
  throw new Error("no tracker");
});

/** For the setup. Each says that it was asked, and the shipped one can refuse with a reason. */
export function askedTrackers<Entry>(shipped: Entry, reason?: string) {
  const connect = (title: string, reason?: string) => () => () => ({
    health: async () => {
      console.log(`${title} was asked`);
      return reason ? { status: "unavailable", reason } : { status: "ok" };
    },
  });
  return [
    { ...shipped, connect: connect("Linear", reason) },
    { id: "connector-second", title: "Second", connect: connect("Second") },
  ];
}
