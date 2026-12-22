import { readFileSync } from "node:fs";

const [command, value, result] = process.argv.slice(2);

if (command === "select") {
  const paths = readFileSync(0, "utf8").split("\0");
  // Published architectural decision records are the only paths exempted from the proof job.
  const docsOnly =
    paths.pop() === "" && paths.length > 0 && paths.every((path) => /^docs\/adr\/[\w.-]+\.md$/.test(path));
  console.log(value !== "pull_request" || !docsOnly);
} else if (command === "gate") {
  if (!((value === "true" && result === "success") || (value === "false" && result === "skipped"))) {
    console.error("Isolation gate requires successful proofs or an explicitly approved skip");
    process.exitCode = 1;
  }
} else {
  console.error("Expected select or gate");
  process.exitCode = 1;
}
