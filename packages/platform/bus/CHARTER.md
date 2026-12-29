---
kind: platform
name: bus
purpose: Publish and receive content-free project wakes over isolated NATS accounts.
imports: [contracts, platform-otel]
entries: [".", "./provision"]
external:
  - { name: "@nats-io/transport-node", verdict: direct, reason: NATS connections and reconnects }
  - { name: "@nats-io/jwt", verdict: direct, reason: Sign account and user claims and read credentials }
---

# platform-bus (platform)

Tells a project's services that something committed, so they read it sooner. A lost wake only delays that read.

## Boundary

- **Owns** the project account claims and limits, the wake permissions of each service identity, account verification on every connection, and wake parsing.
- **Does not own** the operator and broker, storage of accounts and credentials, the list of wake topics, authorization of a caller, outbox delivery, or the state a wake refers to.
- **May import** the contracts, telemetry, and the official NATS client and claims library.

## Interface

- `.`: `connectBus({ servers, credentials, identity }, open?)` opens the bus of one project.
  It refuses a credential whose signed account or user differs from the provisioned `identity`, and a broker that does not confirm the account.
  The optional connection function defaults to the NATS client.
  - `publishWake(topic, eventId?)` resolves once the broker has processed the wake. It rejects while offline or for a topic outside the signed credential.
  - `subscribeWake(topic, onWake)` calls `onWake` without content and returns an unsubscribe function. Malformed wakes, foreign projects, reply subjects, status headers and any headers other than one valid `traceparent` are dropped and marked on the telemetry span.
  - A reconnect serves wakes only after the broker confirms the same account, and closes the bus otherwise. `closed` resolves when the bus stops for good. Call `drain()` on shutdown, suspension or rotation.
- `./provision` is for trusted provisioning only. It takes the operator signing key and system credentials, which no publisher or subscriber may hold.
  - `createAccount(projectId)` returns the public `account` and its `signingSeed`. Store both before pushing.
  - `pushAccount(admin, account)` writes nothing when the broker already holds the same revision, key and limits. It refuses an older revision and stored claims without exactly one revision and one signing key. The broker has no compare-and-set, so **the caller must run account changes one at a time per project**. The project provisioning flow that stores these accounts will provide that serialization.
  - Seeds and credentials are returned only as secrets that print a placeholder. Read them with `revealText()`.
  - `issueCredentials({ account, signingSeed }, service, topics)` signs a user for `api` (receives) or `worker` (receives and publishes). Store the returned `identity` apart from the `credentials`.
  - `rotateAccount(account)` returns the next revision with a new signing seed. Pushing it disconnects every earlier credential of the project.

## State

One connection per bus, in memory. Accounts live in the broker's resolver, tagged with their revision.
