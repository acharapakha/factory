# Factory for Mac and iPhone

Native apps in Swift 6 and SwiftUI, for macOS 26 and iOS 26 and later. They use no web view and no package of anybody else.

- `Mac/`, `Phone/`: the screens of each app. Xcode finds new files there by itself, so the project file rarely changes.
- `FactoryKit/Sources/FactoryModel`: what the screens show, the states of a screen and of a command, the controllers, and `FactorySource`, the only way to the factory.
- `FactoryKit/Sources/FactoryStandIn`: a made-up factory with a scenario for each state that is hard to reach.
- `FactoryKit/Sources/FactoryAPI`: the real factory over HTTP. It only reads so far, and says so with `takesCommands`. The login is behind `LoginStore`.
- `FactoryKit/Sources/FactoryDiff`: a stored change to read before a decision, with `DiffView(bytes:)`. Its `CHARTER.md` says what it promises.
- `generated/`: words and types that `node scripts/apple-generate.ts` takes from the terminal, the board and the HTTP contract. `scripts/apple-generate.test.ts` fails when they are out of date.

Both apps link the one product `FactoryKit`. A new target is added to its list in `Package.swift`.

## Build a screen

1. Take a controller: `ScreenController.board(source)`, `.queue(source)`, `.detail(of: id, source)`, or `ApprovalController(approval, board: board, source)` and `CommandController(source)`. Keep it in `@State`, and let the board go on running while a request is open: a decision needs both.
2. Start it with `.task { await controller.run() }`. It asks again by itself and stops when the view is gone.
3. Show each case of `state`. An old answer stays visible with `staleNote`, and `item.status(in: state)` then promises and offers nothing. Whether a decision is offered is only `canApprove` and `canReject`. Everything is sorted and worded already, so a view does no work.
4. A command is sent once. While its end is unknown the controller asks for it; `ask()` asks at once, and `giveUp()` lets the owner decide anew.
5. Look at it in every scenario.

Text from outside (`title`, a review, a line of a change) is shown as plain text: `Text(verbatim:)`.

## Run

Open `Factory.xcodeproj` and run `FactoryMac` or `FactoryPhone`. The scheme's launch argument `-scenario <name>` chooses a scenario from `Scenario.swift`. Without Xcode:

```bash
xcodebuild build -project Factory.xcodeproj -scheme FactoryMac -destination platform=macOS -derivedDataPath DerivedData
open DerivedData/Build/Products/Debug/FactoryMac.app --args -scenario answerLost
```

There is no signing team in the project. To run on a phone, set your own in Xcode and don't commit it.

## Test

```bash
swift test --package-path FactoryKit
xcodebuild test -project Factory.xcodeproj -scheme FactoryPhone -destination 'platform=iOS Simulator,name=iPhone 17'
```

No test takes the mouse or the keyboard, reads a login or leaves this machine. With `FACTORY_TEST_API=<address>` the HTTP source is also read against a development API that runs there.
