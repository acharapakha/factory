// `node --test` runs each file in a process of its own, which would wait on if only the runner is killed. A client's
// tests may not import the testkit, which does the same for the other tests.
if (process.env.NODE_TEST_CONTEXT) {
  const runner = process.ppid;
  setInterval(() => {
    if (process.ppid !== runner) process.kill(process.pid, "SIGKILL");
  }, 500).unref();
}
