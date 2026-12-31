// The only pane process. Its input is a private connection to the host. A terminal key reaching
// this process would violate read-only mode, so fail closed even if a binding changes.
import { connect } from "node:net";
import { createInterface } from "node:readline";
import { VIEW_LOADING_LABEL } from "@acharapakha/factory-ports/attach-view";

import { pane } from "./format.ts";

const display = pane();
let empty = VIEW_LOADING_LABEL;
function draw() {
  const { columns, rows: height } = process.stdout;
  process.stdout.write(`\x1b[?25l\x1b[H\x1b[2J${display.screen(columns, height, empty).replaceAll("\n", "\r\n")}`);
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
    draw();
  }, 2000);
});
let pending = false;
createInterface({ input: feed }).on("line", (line) => {
  display.receive(line);
  if (!pending) {
    pending = true;
    setImmediate(() => {
      pending = false;
      draw();
    });
  }
});
