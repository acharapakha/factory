# Factory for Mac and iPhone

Native apps in Swift 6 and SwiftUI, for macOS 26 and iOS 26 and later. They use no web view and no package of anybody else.

- `Mac/`, `Phone/`: the screens of each app. Xcode finds new files there by itself, so the project file rarely changes.
- `FactoryKit/Sources/FactoryModel`: what the screens show, the states of a screen and of a command, the controllers, `FactoryDesk`, which holds them and is the only one that sends, and `FactorySource`, the only way to the factory.
- `FactoryKit/Sources/FactoryStandIn`: a made-up factory with a scenario for each state that is hard to reach. A release build has nothing of it.
- `FactoryKit/Sources/FactoryAPI`: the real factory over HTTP. Each command is noted on the device before it is sent, once, and the note goes when the owner has seen its end. A note holds the ID, the operation, the subject and digests. A direct refusal adds only a known problem code or an unknown marker. No authenticator code or private reason is saved. `FactorySession` leads from the start of an app to a source: sign-in, project, and a command from before. An app has one, shared by all its windows. The login is behind `LoginStore`.
- `FactoryKit/Sources/FactoryEntry`: `FactoryGate`, the page that stands before the screens while there is no desk, and `SignOutButton`. On the iPhone it also covers everything while the app is not active. That was checked by hand: with a sheet open, the picture that the system keeps of the app showed only the cover.
- `FactoryKit/Sources/FactoryDiff`: a stored change to read before a decision, with `DiffView(change:)`. Its `CHARTER.md` says what it promises.
- `generated/`: words and types that `node scripts/apple-generate.ts` takes from the terminal, the board and the HTTP contract. `scripts/apple-generate.test.ts` fails when they are out of date.

Both apps link the one product `FactoryKit`. A new target is added to its list in `Package.swift`.

## Build a screen

1. Take the `FactoryDesk` that `FactoryGate` gives, or make one with the made-up source. There is one for the whole app and it lives as long as the sign-in: what was sent and how it ended stays there when a page goes. The app starts `desk.run()` once with `.task`. It keeps `desk.board` up to date and asks about all that is outstanding; `desk.queue.run()` runs only while tickets are shown.
2. A page calls `desk.open(subject)` before it is shown and `desk.close(subject)` when it is gone for good. Between them `desk.approval(id)` and `desk.command(subject)` are there. It reads them from the desk each time, for a request that changed is opened anew. The page starts their `run()`, or `ScreenController.detail(of: id, source)`, with `.task`. That stops when the view is gone.
3. Show each case of `state`. An old answer stays visible with `staleNote`, and `item.status(in: state)` then promises and offers nothing. Everything is sorted and worded already, so a view does no work. How a request was closed is `approval.end` and not the card's, for a card can be older than what was done here.
4. Send with a confirmation. `desk.offers(subject)` says for which commands there can be one. `desk.confirm(.command(kind), about: subject)` makes `desk.confirmation`: show its `facts`, for an approval with all lines. A start shows `text` and `changes` with `TicketTextView` as soon as the text is there. An approval and a start are `.asking` at first, and unread: put `.factoryRead(reading)` on all that stands beside the last yes, and call `desk.hasShownAll(confirmation.id)` when `reading.isWhole`. Until then show `Confirmation.unreadText` and a "Read on" button that calls `reading.readOn(scroll)`, the way for a keyboard and VoiceOver. The button is there when `isComplete(words)` says so, and calls `desk.carryOut(confirmation.id, words)`. Don't close the confirmation before that, for it is what is compared and sent. Call `desk.checkConfirmation()` when `desk.isConfirmationValid` changes. `desk.goBack()`, `close` and another confirmation make it void, with any late answer to it. `desk.note` says why one closed by itself. While its facts are old it stays open and nothing can be sent: `desk.checkingProblem` says why there is nothing newer.
5. A command is sent once. While its end is unknown it is asked for, and the owner can stop that with a confirmation of `.giveUp` where `state.canGiveUp` says so. The next command is offered when the owner has read the end, `dismiss()`. That end stays, with `isStuck`, until its note is gone from the device. `desk.outstanding` is what the owner still has to read, and each approval that can perhaps be taken back: show a way to all of it on every page. `desk.startHold(of: key)` says why a ticket can't be started.
6. Look at it in every scenario.

## What a command is bound to

- An approval, a rejection and a withdrawal name the digest that was read, and the factory compares it.
- Right before it sends, the desk compares what the confirmation showed with what is known then, and nothing can come between the two. The source gets what was shown, never something newer.
- One question at a time is open for each request, whatever page asks. After a failed one there is none.
- `resume` and `cancel` name the revision and the stopped run that were shown. The item is read again right before, and one that differs is refused here, as `notAsShown`. The factory compares the revision once more. A run that changes without another revision, between that last look and the factory, is noticed only by a resume, which names the run.
- `start` names the revision of the text that was read: title, description and comments. The factory compares it when it takes the ticket, and one that differs is refused. The desk then asks again and says what is different. What only the queue knows, such as the priority and what the ticket waits for, is compared here with an answer that can be a minute old. A factory that doesn't offer `GetTicket` would start any text, so no start is offered for it.

An approval from before a new start of the app is known by its note. After the owner's OK the desk keeps the way to it, until a card says that it can't be taken back. When the app ends after that OK, this way is lost, and only the terminal can take it back.

Text from outside (a review, a line of a change) is shown as plain text: `Text(verbatim:)`. A title is shown only by `OutsideTitleView`, in quotation marks and with its source, so that it can't pass for a statement of the factory. The page of a ticket may lead only to `desk.link(to: ticket)`. A "Try again" calls `desk.refresh()`: a refused queue hides the board, too, and is then asked as well.

## Run

Open `Factory.xcodeproj` and run `FactoryMac` or `FactoryPhone`. The scheme's launch argument `-scenario <name>` chooses a scenario from `Scenario.swift`. Without the argument the app asks for the address of a real factory and for a login. Make one for each device on the machine of the factory, with its `FACTORY_LOGIN_ROOT` set:

```bash
node apps/api/src/main.ts login create mac --channel macos
node apps/api/src/main.ts login create phone --channel ios
```

Each prints its login once. The same command renews it after 30 days, and `login revoke phone` ends it. A login from before channels existed stays `api` until a new one is made, under another name: a renewal can't change it. A Mac app without a signing team can't keep the login, so it asks at each start.

The factory doesn't say whose login it is. So a command that was noted with an earlier login is taken over only when the factory gives the present login a receipt with the same digest of all that was sent. Without that the app says how many there are, and not what they are about, and refuses to send the same thing again. When no receipt can come any more, the owner can say that they have checked, and only the note of that one command goes. A sign-out removes only the notes of the login that leaves.

Without Xcode:

```bash
xcodebuild build -project Factory.xcodeproj -scheme FactoryMac -destination platform=macOS -derivedDataPath DerivedData
open DerivedData/Build/Products/Debug/FactoryMac.app --args -scenario answerLost
```

There is no signing team in the project. To run on a phone, set your own in Xcode and don't commit it.

## Test

```bash
swift test --package-path FactoryKit
swift build --package-path FactoryKit -c release --build-tests -Xswiftc -enable-testing
xcodebuild test -project Factory.xcodeproj -scheme FactoryPhone -destination 'platform=iOS Simulator,name=iPhone 17'
```

The second line only builds: a release has no made-up factory, and the tests have to do without it there. No test takes the mouse or the keyboard, reads a login or leaves this machine. With `FACTORY_TEST_API=<address>` the HTTP source is also read against a development API that runs there. With `FACTORY_TEST_ROOT=<checkout>` the tests start that API themselves and send commands: a lost reply, a confirmation that is over, two devices at once.
