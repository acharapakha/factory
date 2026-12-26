import type { TicketQueue } from "@acharapakha/factory-contracts";
import { withQueueWork } from "@acharapakha/factory-features/intake/api";

type List = NonNullable<TicketQueue["answer"]>["list"];
type Ticket = List["tickets"][number];

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000 - 5_000).toISOString();
const after = (...states: [number, Ticket["dependsOn"][number]["state"]][]) =>
  states.map(([number, state]) => ({ key: `EX-${number}`, state }));

function ticket(number: number, more: Partial<Ticket> = {}): Ticket {
  const { dependsOn = [] } = more;
  return {
    key: `EX-${number}`,
    title: `Title of EX-${number}`,
    url: `https://linear.app/example/issue/EX-${number}/title`,
    state: "unstarted",
    priority: "none",
    createdAt: ago(number * 60),
    ready: dependsOn.every(({ state }) => state === "closed"),
    ...more,
    dependsOn,
  } as Ticket;
}

const FEW: readonly Ticket[] = [
  ticket(31, { priority: "urgent", title: "Let a person leave a project" }),
  ticket(32, { priority: "high", title: "<img src=x onerror=alert(1)>", url: "https://linear.app.evil.example/EX-32" }),
  ticket(33, {
    priority: "high",
    title: "Send the invoice as a file",
    dependsOn: after([31, "open"], [34, "open"], [40, "closed"]),
  }),
  ticket(34, { state: "started", title: "Store the invoices" }),
  // The factory works on this one already. The tracker's last answer is from before that.
  ticket(1, { priority: "medium", title: "Keep the export of a large project from timing out" }),
  ticket(35, { title: "Remind of an invoice that is not paid", dependsOn: after([33, "open"], [90, "open"]) }),
  ticket(36, { title: "Remove the old invoice page", dependsOn: after([91, "cancelled"], [92, "unknown"]) }),
  // A circle of three, and one that only waits for it.
  ticket(37, { title: "Count the open invoices", dependsOn: after([38, "open"]) }),
  ticket(38, { title: "List the open invoices", dependsOn: after([39, "open"]) }),
  ticket(39, { title: "Mark an invoice as open", dependsOn: after([37, "open"]) }),
  ticket(41, { title: "Show the count on the first page", dependsOn: after([37, "open"]) }),
];
/** Every third is ready, and the others wait for one to three tickets before them. */
const MANY: readonly Ticket[] = Array.from({ length: 60 }, (_, index) => {
  const number = 101 + index;
  const before = [1, 4, 7].slice(0, index % 3).map((less): [number, "open"] => [number - less, "open"]);
  return ticket(number, {
    title: `A ticket with a title that is about as long as real ones are, number ${index + 1}`,
    dependsOn: after(...before.filter(([key]) => key > 100)),
  });
});

/** What the factory says about the tracker's tickets in each scenario of the board. */
export function queueAnswers() {
  let asked = 0;
  return (scenario: string, { refresh }: { readonly refresh?: string }) => {
    const queue = { projectId: "proj-1", source: "linear", asking: false };
    const list = (tickets: readonly Ticket[], complete = true): List => ({
      tickets: [...tickets],
      complete,
      backlog: { count: 12, complete },
    });
    if (refresh === "now") asked += 1;
    const working = new Set(["usual", "one-open", "tracker-failed"].includes(scenario) ? ["EX-1"] : []);
    const answer = { at: ago(asked > 0 ? 0 : 3), list: withQueueWork(list(FEW), working) };
    switch (scenario) {
      case "no-tracker":
        return { projectId: "proj-1", asking: false };
      case "no-tickets":
        return { ...queue, answer: { ...answer, list: list([]) } };
      case "sixty":
        return { ...queue, answer: { ...answer, list: list(MANY, false) } };
      case "first-question":
        return { ...queue, asking: true };
      case "tracker-failed":
        return {
          ...queue,
          answer: { ...answer, at: ago(75) },
          failure: { at: ago(4), reason: "timeout" },
        };
      case "one-waits": {
        const [first, ...others] = FEW;
        if (!first) throw new Error("The fixture has no ticket");
        const moved = { ...first, ready: false, dependsOn: after([32, "open"]) };
        return { ...queue, answer: { ...answer, list: list([moved, ...others]) } };
      }
      case "old":
        return { ...queue, answer: { ...answer, at: ago(75) } };
      case "just-failed":
        return { ...queue, answer, failure: { at: ago(1), reason: "timeout" } };
      case "queue-away":
        throw new Error("The queue is away");
      default:
        return {
          ...queue,
          answer,
          ...(asked > 1 && refresh === "now" && { refreshFrom: new Date(Date.now() + 50_000).toISOString() }),
        };
    }
  };
}
