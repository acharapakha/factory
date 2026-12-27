---
kind: app
name: web
purpose: "The board of a project in the browser, with a small server of its own."
imports: [contracts/sdk]
external:
  - { name: "@astryxdesign/core", verdict: direct, reason: "the components of the page" }
  - { name: "@stylexjs/stylex", verdict: direct, reason: "the styles that the components need at run time" }
  - { name: react, verdict: direct, reason: "renders the page" }
  - { name: react-dom, verdict: direct, reason: "renders the page" }
  - { name: vite, verdict: direct, reason: "builds the page when the server starts" }
  - { name: "@types/react", verdict: direct, dev: true, reason: "types of react" }
  - { name: "@types/react-dom", verdict: direct, dev: true, reason: "types of react-dom" }
  - { name: playwright-core, verdict: direct, dev: true, reason: "drives an installed Chrome in the test of the page" }
  - { name: "@axe-core/playwright", verdict: direct, dev: true, reason: "checks the page's accessibility" }
entries: [".", "./view", "./client"]
bin: [factory-web]
---

# web (app)

Purpose: The board of a project in the browser, with a small server of its own.

## Boundary

A client of the factory. It shows and changes nothing. Of the workspace it imports only the generated client, `contracts/sdk`. `src/page/` runs in the browser and asks only this app's server. Everything else runs in that server, which alone holds the factory's login: no answer and no page ever contains it.

What isn't known is said to be unknown. An answer older than a minute, or one that the last question didn't renew, is shown as old, and then nothing says that nobody is needed.

If the factory refuses the board's login on a read, the board drops the project's data and cancels outstanding reads. Only the notice and sign-out remain until the refused read succeeds and the board is read afresh.

A request for an approval is shown only while the board's last answer has it with the same digest. The command that decides it stands there only when, in addition, that answer is fresh, both answers say that a decision is possible, and the change could be read.

Every command on a page is made in `src/page/commands.ts`. It takes nothing but IDs of the contracts' form, whether they come from an answer or from the page's address, and gives no command otherwise. A file's name never gets into an address: links to files hold numbers.

`src/page/card-lines.ts` lists the lines of a request that are harmless. Every other line of the factory stands in the box that the owner reads before a decision. `scripts/board-words.test.ts` holds the list against the code that writes the lines.

`src/change-text.ts`, `src/page/reason-text.ts`, `src/page/status-sentence.ts` and `src/page/usage-text.ts` are the terminal's own files, copied, because a client app may not import another app. A test keeps them the same.

## Interface

- `factory-web` builds the page and serves it on both loopback addresses, as `http://factory.localhost:<port>`. A page that can't be built is replaced by one that says so. Settings: `FACTORY_API_URL`, `FACTORY_TOKEN`, `FACTORY_PROJECT`, `FACTORY_BOARD_PORT` and `FACTORY_BOARD_ROOT`, a private folder.
- `./view` is what a card says, as a pure function of the board's answer. It is there for its test: no other unit imports an app.
- `./client` is the board's controller and source boundary, with an in-memory scenario source for tests and previews. No other unit imports an app.
- `factory-web code` prints a new one-time code. It works once, for five minutes and five tries.
- `GET /` and the files of the page need no login. They hold nothing of the project.
- `POST /login` with `{"code"}` opens a session of 30 days. It needs two values: a cookie that no script can read, and a key that the page keeps for its own origin and sends along. A browser gives the cookie to every port of `factory.localhost`, so the cookie alone opens nothing. Only the page itself may send this request.
- `POST /logout` with `{}` ends only the session named by the cookie and key and clears the cookie. It has the same request checks as `/login`.
- `GET /data/board` gives the newest items, the open approvals and whether each is critical. It needs a session. All tabs share an answer for 4 seconds, and one question at a time.
- `GET /data/approvals/<id>` gives one approval with its exact change, under the same rules. The change is sent only when its bytes have the digest that the approval names. At most 5,000 lines are sent, with the number of the others.
- `GET /data/usage/<id>` gives the agent time and the tokens of one item, under the same rules. The page of an item asks when it opens and at each new step of the item, never for the list. If it gets no answer, only that line of the page says so.
- `GET /data/queue` gives the tracker's tickets as the factory last read them, under the same rules, and `GET /data/queue/now` asks for a new answer. The factory alone decides when the tracker is asked: at most every ten minutes, or once a minute for `now`, for all tabs and programs together. A page out of sight asks nothing.
- Every text in an answer has its control, direction and invisible characters written out, line ends too.
- Nothing else is served. Another `Host` is refused, so a foreign name that points at this machine reaches nothing.

## Limit

The factory has no login yet that can only read. The one this server holds is the owner's, so whoever takes over the server's process could do what the owner can in the terminal: start and cancel work, and approve where no code is asked for. This code calls only seven reads: `ListWork`, `GetInbox`, `GetApproval`, `GetApprovalMark`, `GetEntryEvidence`, `GetSpend` and `GetTicketQueue`. The login has a name of its own, `factory-board`, so it can be ended alone.

## State

`code.json` and `sessions.json` in `FACTORY_BOARD_ROOT`: digests of the present code and of the open sessions. `lock` keeps two changes of them apart. Whoever removes `sessions.json` signs out every browser.
