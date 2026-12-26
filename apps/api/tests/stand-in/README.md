# Development API

After installing workspace dependencies, run this from the repository root:

```sh
bash apps/api/tests/stand-in/start.sh
```

Copy the numeric loopback URL printed after `API`. Use it as the factory URL
(`FACTORY_API_URL` for the board server), with project `proj-1` and bearer
`synthetic-alice` (`FACTORY_PROJECT` and `FACTORY_TOKEN` for the board).
`synthetic-phone` is a second session for the same owner. Both are fixed
development logins. Use Control-C to stop the server. Run native clients or a
simulator on the same Mac as the server.

The server uses the ordinary HTTP router, including discovery, input
validation and problem responses. The startup world has work in several states,
tracker tickets and two pending approvals (`appr-2` and `appr-3`). Approval
evidence uses the approval ID. To approve, issue a challenge, read
`GetApprovalQuestion` and answer with `yes`. To recover a command, look up its ID
with `GetCommand`. Discovery lists the operations served by this process.

An optional argument selects an initial scenario, for example `one-stopped`,
`changed`, `no-change` or `tracker-failed`. Restart to get a fresh world. Tests
start a separate process for each world. Child-process IPC accepts a scenario
name, `{now: epochMilliseconds}`, or `{dropReplyFor: commandId}`. From the
launcher terminal, enter `scenario <name>`, `now <epochMilliseconds>`,
`advance <milliseconds>` or `drop <commandId>`, one per line. `--no-tracker`
disables the tracker for the run. All state is in memory.

## Command scenarios

Run each against a fresh world and use a new command ID for each intent.

- **Expired proof.** Issue a challenge for `appr-2` and advance the clock to
  `expiresAt`. The question is `expired`. Submitting its proof yields
  `access_denied`, the card stays pending, and a fresh challenge can be used.
- **Two devices.** Issue a challenge for `appr-2` in each session. Submit both
  decisions with their own proofs. One receipt is `applied`, the other call
  gets `stale_revision`, and the open inbox no longer contains that request.
- **Lost reply.** Enter `drop <commandId>` with the decision's ID and submit
  it. The connection closes. `GetCommand` with the original ID returns the
  applied receipt, which the second session can also look up.
