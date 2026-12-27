# Factory for Mac and iPhone

Native apps in Swift 6 and SwiftUI, for macOS 26 and iOS 26 and later. They use no web view and no package of anybody else.

- `Mac/`, `Phone/`: the screens of each app. Xcode finds new files there by itself, so the project file rarely changes.
- `FactoryKit/Sources/FactoryModel`: what the screens show, the states of a screen and of a command, the controllers, and `FactorySource`, the only way to the factory.
- `FactoryKit/Sources/FactoryStandIn`: a made-up factory with a scenario for each state that is hard to reach. A release build has nothing of it.
- `FactoryKit/Sources/FactoryAPI`: the real factory over HTTP. Each command is noted on the device before it is sent, once, and the note goes when the owner has seen its end. A note holds the ID, the operation, the subject and digests, never a code or a reason. `FactorySession` leads from the start of an app to a source: sign-in, project, and a command from before. An app has one, shared by all its windows. The login is behind `LoginStore`.
- `FactoryKit/Sources/FactoryEntry`: `FactoryGate`, the page that stands before the screens while there is no source, and `SignOutButton`. On the iPhone it also covers everything while the app is not active. That was checked by hand: with a sheet open, the picture that the system keeps of the app showed only the cover.
- `generated/`: words and types that `node scripts/apple-generate.ts` takes from the terminal, the board and the HTTP contract. `scripts/apple-generate.test.ts` fails when they are out of date.

Both apps link the one product `FactoryKit`. A new target is added to its list in `Package.swift`.

## Build a screen

1. Take a controller: `ScreenController.board(source)`, `.queue(source)`, `.detail(of: id, source)`, or `ApprovalController(approval, board: board, source)` and `CommandController(source)`. Keep it in `@State`, and let the board go on running while a request is open: a decision needs both.
2. Start it with `.task { await controller.run() }`. It asks again by itself and stops when the view is gone.
3. Show each case of `state`. An old answer stays visible with `staleNote`, and `item.status(in: state)` then promises and offers nothing. Whether a decision is offered is only `canApprove` and `canReject`. Everything is sorted and worded already, so a view does no work.
4. A command is sent once. While its end is unknown the controller asks for it; `ask()` asks at once, and `giveUp()` lets the owner decide anew where `state.canGiveUp` says so. It is false when the device could not forget the command. `CommandController(source, about: .item(id))` also takes up what was sent before the page was opened. A confirmation shows its button only while `offers(action, board, queue)`, or `offers(action)` for a request, is true, and sends with `send(action, board, queue)`, or `approve`, `reject` and `withdraw`: they look once more and are false when it was no longer offered. `startHold(of: key, board, queue)` says why a ticket can't be started. After a command the next one is offered when the owner has seen its end, `dismiss()`. `start`, `resume` and `cancel` carry what the owner saw: the `Ticket` as listed, or the item's `record.version`. Take it when the confirmation opens and send that one, not a newer one.
5. Look at it in every scenario.

## What a command is bound to

- An approval, a rejection and a withdrawal name the digest that was read, and the factory compares it.
- `resume` and `cancel` name the revision and the stopped run that were shown. The item is read again right before, and one that differs is refused here, as `notAsShown`. The factory compares the revision once more. A run that changes without another revision, between that last look and the factory, is noticed only by a resume, which names the run.
- `start` can name only the key, for the factory has nothing yet to compare a ticket with. The queue is read again right before, and a ticket that differs in anything that the queue says of it is refused. A small window is left: the tracker is asked at most once a minute, so that answer can be a minute old, and the factory reads the ticket once more when it starts it. The queue doesn't hold the ticket's description, so a change of only that is never noticed here. Closing this needs a revision or a digest of the ticket in the contract.

Text from outside (`title`, a review, a line of a change) is shown as plain text: `Text(verbatim:)`.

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
