// The only pane process. Its input is a private connection to the host. A terminal key reaching
// this process would violate read-only mode, so fail closed even if a binding changes.
import { connect } from "node:net";
import { createInterface } from "node:readline";
import { VIEW_LOADING_LABEL, VIEW_ROW_LIMIT } from "@acharapakha/factory-ports/attach-view";

const rows: string[] = [];
let gap = false;
let empty = VIEW_LOADING_LABEL;
function draw() {
  const { columns, rows: height } = process.stdout;
  const visible = rows.slice(-Math.max(1, height - Number(gap)));
  if (!visible.length) visible.push(empty);
  if (gap) visible.unshift("[updates dropped]");
  process.stdout.write(`\x1b[?25l\x1b[H\x1b[2J${visible.map((line) => line.slice(0, columns)).join("\r\n")}`);
}

process.stdin.setRawMode(true);
process.stdin.once("data", () => process.exit(1));
process.stdout.on("resize", draw);
const feed = connect("feed");
feed.on("error", () => process.exit(1));
feed.on("close", () => process.exit(0));
feed.on("connect", () => {
  draw();
  feed.write("ready");
  setTimeout(() => {
    empty = "Waiting for first turn";
    if (!rows.length) draw();
  }, 2000);
});
let pending = false;
createInterface({ input: feed }).on("line", (line) => {
  if (line === "") gap = true;
  else {
    rows.push(line);
    if (rows.length > VIEW_ROW_LIMIT) rows.shift();
  }
  if (!pending) {
    pending = true;
    setImmediate(() => {
      pending = false;
      draw();
    });
  }
});
