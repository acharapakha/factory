import XCTest

nonisolated final class PhoneUITests: XCTestCase {
  @MainActor private func launch(_ arguments: String...) -> XCUIApplication {
    continueAfterFailure = false
    let app = XCUIApplication()
    app.launchArguments = (arguments.contains("-scenario") ? [] : ["-recordPhone"]) + arguments
    app.launch()
    return app
  }

  @MainActor private func tap(_ element: XCUIElement) {
    XCTAssertTrue(element.waitForExistence(timeout: 10))
    element.tap()
  }

  @MainActor private func leaveAndReturn(_ app: XCUIApplication) {
    XCUIDevice.shared.press(.home)
    XCTAssertTrue(app.wait(for: .runningBackground, timeout: 10))
    app.activate()
  }

  @MainActor func testCodeConfirmsTheDisplayedMergeAndBothMenusLeadBackToIt() {
    let app = launch("-textSize", "ax5")
    tap(app.buttons["Go to decision"])
    tap(app.buttons["Approve…"])
    let code = app.secureTextFields.firstMatch
    XCTAssertTrue(app.buttons["Read on"].waitForExistence(timeout: 10))
    XCTAssertFalse(code.exists || app.buttons["Confirm approval"].exists)
    readOn(app)
    XCTAssertTrue(code.waitForExistence(timeout: 10))
    XCTAssertEqual(code.label, "One-time authenticator code")
    tap(app.buttons["Go to the code"])
    // Only the sheet's lines count. The page underneath also names this merge.
    let merge = app.staticTexts.matching(identifier: "confirmation-line")
      .matching(NSPredicate(format: "label CONTAINS 'method: squash'")).firstMatch
    XCTAssertTrue(merge.exists)
    // The page is still on its way there, and a tap now would land beside the field.
    checkCodeIsInSight(app, "largest text")
    code.tap()
    XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 10))
    checkCodeIsInSight(app, "largest text with the keyboard")
    code.typeText("6529317")
    // Why: the keyboard covered the button, and a seventh digit went out with the code.
    let confirm = app.buttons["Confirm approval"]
    waitForValue(of: code, "six digits") { $0.count == 6 }
    // The page goes up a moment after the keyboard, and on a slow machine that is late.
    XCTAssertTrue(confirm.wait(for: \.isHittable, toEqual: true, timeout: 10))
    XCTAssertTrue(confirm.isEnabled)
    XCTAssertLessThanOrEqual(confirm.frame.maxY, app.keyboards.firstMatch.frame.minY)
    leaveAndReturn(app)
    // The connection is gone. The sheet says so instead of checking without an end.
    let problem = app.staticTexts.matching(NSPredicate(format: "label ENDSWITH 'Nothing was sent.'")).firstMatch
    XCTAssertTrue(problem.waitForExistence(timeout: 10))
    XCTAssertFalse(confirm.exists)
    leaveAndReturn(app)
    XCTAssertTrue(confirm.wait(for: \.isEnabled, toEqual: true, timeout: 10))
    tap(confirm)
    let result = app.buttons["Take back…"]
    XCTAssertTrue(result.waitForExistence(timeout: 10))
    XCTAssertTrue(result.isHittable)
    let menu = app.buttons["Sent requests and results"]
    XCTAssertFalse(menu.exists)
    XCTAssertTrue(confirm.waitForNonExistence(timeout: 10))
    tap(app.buttons["BackButton"])
    tap(menu)
    let entry = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Approve request approval-41' AND label CONTAINS 'second factor'")).firstMatch
    tap(entry)
    // In the largest text the result at the bottom covers this button until the page is scrolled, and perhaps its middle.
    let work = app.buttons["Open work item"]
    XCTAssertTrue(work.waitForExistence(timeout: 10))
    for _ in 0..<4 where work.frame.minY > app.frame.midY * 0.8 {
      app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.45))
        .press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.2)))
    }
    work.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.1)).tap()
    tap(menu)
    tap(entry)
    XCTAssertTrue(result.waitForExistence(timeout: 10))
  }

  /// Why: a short request was all in sight at once, and then the page went down to the field for the code by itself. Its
  /// title was gone before anybody could have read it.
  @MainActor func testNothingTakesTheTitleOfAShortRequestAway() {
    // Larger than usual: the request has room on this screen, and the field below it has none.
    let app = launch("-scenario", "code", "-open", "approval:approval-42", "-textSize", "xxl")
    tap(app.buttons["Go to decision"])
    tap(app.buttons["Approve…"])
    let code = app.secureTextFields.firstMatch
    XCTAssertTrue(code.waitForExistence(timeout: 10))
    // The page would move now, if it did. Only the title on the sheet can be hit: that of the page lies under it.
    _ = code.waitForNonExistence(timeout: 2)
    let titles = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Pull request title'")).allElementsBoundByIndex
    let bar = app.navigationBars["Confirm approval"].frame
    XCTAssertTrue(titles.contains { $0.isHittable && $0.frame.minY >= bar.maxY - 1 }, "\(bar), \(titles.map(\.frame))")
    tap(app.buttons["Go to the code"])
    checkCodeIsInSight(app, "short request")
  }

  @MainActor func testChangedRequestClosesTheSheetAndLeavesTheExplanation() {
    let app = launch()
    tap(app.buttons["Go to decision"])
    tap(app.buttons["Reject and end item…"])
    XCTAssertTrue(app.buttons["Go back"].waitForExistence(timeout: 10))
    let reason = app.textViews.firstMatch.exists ? app.textViews.firstMatch : app.textFields.firstMatch
    XCTAssertTrue(reason.waitForExistence(timeout: 10))
    XCTAssertEqual(reason.label, "Reason (required)")
    reason.tap()
    reason.typeText("Check the change")
    leaveAndReturn(app)
    let alert = app.alerts["Confirmation closed"]
    XCTAssertTrue(alert.waitForExistence(timeout: 10))
    XCTAssertTrue(alert.staticTexts["The request has changed. Read it again. Nothing was sent."].exists)
    tap(alert.buttons["OK"])
    XCTAssertTrue(reason.waitForNonExistence(timeout: 10))
  }

  /// Why: the refusal stood at the top of the page while the owner was at its end, so it looked as if nothing had happened.
  @MainActor func testRefusedCodeIsInSightWithoutScrolling() {
    let app = launch("-scenario", "code", "-open", "approval:approval-41")
    tap(app.buttons["Read the change"])
    // Why: the count that comes with the first letter took the keyboard away.
    tap(app.buttons["Find"])
    let search = app.textFields["Find in the change"]
    XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 10))
    search.typeText("t")
    XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS ' of '")).firstMatch.waitForExistence(timeout: 10))
    XCTAssertTrue(app.keyboards.firstMatch.exists)
    search.typeText("otp")
    waitForValue(of: search, "totp") { $0 == "totp" }
    tap(app.buttons["Close"])
    tap(app.buttons["Back to request"])
    tap(app.buttons["Approve…"])
    let confirm = app.buttons["Confirm approval"]
    XCTAssertTrue(confirm.waitForExistence(timeout: 10))
    XCTAssertFalse(confirm.isEnabled)
    let code = app.secureTextFields.firstMatch
    for _ in 0..<6 where !(code.exists && code.isHittable) { app.swipeUp() }
    tap(code)
    XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 10))
    checkCodeIsInSight(app, "normal text with the keyboard")
    code.typeText("111111")
    tap(confirm)
    let ok = app.buttons["OK"]
    XCTAssertTrue(ok.waitForExistence(timeout: 10))
    XCTAssertTrue(ok.isHittable)
    let refusal = app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'The code was refused'")).firstMatch
    XCTAssertTrue(refusal.waitForExistence(timeout: 10) && refusal.isHittable)
  }

  /// Why: the answer had worked, and its page then said in red that the request can't be read.
  @MainActor func testAfterARejectionThePageSaysHowItEnded() {
    let app = launch("-scenario", "everyday", "-open", "approval:approval-42")
    tap(app.buttons["Go to decision"])
    tap(app.buttons["Reject and end item…"])
    let reason = app.textViews.firstMatch.exists ? app.textViews.firstMatch : app.textFields.firstMatch
    tap(reason)
    reason.typeText("No")
    tap(app.buttons["Reject and end item"])
    tap(app.buttons["OK"])
    XCTAssertTrue(app.staticTexts["It was rejected or sent back."].waitForExistence(timeout: 10))
    XCTAssertFalse(app.staticTexts["Could not read request"].exists || app.buttons["Try again"].exists)
  }

  /// Why: the button asked only for the request, and nothing of a refused project is read before the project itself.
  @MainActor func testTryAgainBringsTheRequestBackAfterTheProjectWasRefused() {
    let app = launch("-lostProject")
    tap(app.buttons["Try again"])
    XCTAssertTrue(app.buttons["Go to decision"].waitForExistence(timeout: 10))
    XCTAssertFalse(app.buttons["Try again"].exists)
  }

  @MainActor func testBoardOpensATicketWithoutShowingTrackerCodes() {
    let app = launch("-boardTest")
    // The list draws only what is in sight, and a ticket that waits stands far down.
    let ticket = app.buttons.matching(NSPredicate(format: "label CONTAINS 'LIB-51,'")).firstMatch
    XCTAssertTrue(app.staticTexts["Board"].firstMatch.waitForExistence(timeout: 10))
    for _ in 0..<12 where !(ticket.exists && ticket.isHittable) { app.swipeUp() }
    tap(ticket)
    // The row says both to VoiceOver. The texts inside it have no value.
    let dependency = app.staticTexts.matching(
      NSPredicate(format: "label == 'LIB-12' AND value CONTAINS 'State unknown'")).firstMatch
    XCTAssertTrue(dependency.waitForExistence(timeout: 10))
  }
}

extension XCTestCase {
  /// Typed text reaches the field a moment later, on a busy simulator sign by sign.
  @MainActor func waitForValue(of field: XCUIElement, _ expected: String, _ matches: @escaping (String) -> Bool) {
    let arrived = NSPredicate { _, _ in MainActor.assumeIsolated { matches(field.value as? String ?? "") } }
    let result = XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: arrived, object: nil)], timeout: 10)
    XCTAssertEqual(result, .completed, "\(expected), but it has \((field.value as? String)?.count ?? 0) signs")
  }

  /// The way of somebody who can't scroll by sight: the same button until all was on the screen.
  @MainActor func readOn(_ app: XCUIApplication) {
    let more = app.buttons["Read on"]
    XCTAssertTrue(more.waitForExistence(timeout: 10))
    more.tap()
    // It goes a moment after the last page has come to rest, so it must not be looked for and tapped in between.
    for _ in 0..<30 {
      if more.waitForNonExistence(timeout: 1) { break }
      more.tap()
    }
    XCTAssertFalse(more.exists)
  }

  /// The box to fill in stands whole between the bars. Why: it came up under the lower one, and nothing led to it.
  @MainActor func checkCodeIsInSight(_ app: XCUIApplication, _ look: String) {
    let code = app.secureTextFields.firstMatch, confirm = app.buttons["Confirm approval"], top = app.navigationBars["Confirm approval"]
    let padding: CGFloat = 12
    // Until the box is whole in sight, the button that leads to it stands there instead.
    guard confirm.waitForExistence(timeout: 10) else { return XCTFail("\(look): the page doesn't get to the code") }
    func isInSight() -> Bool {
      code.frame.maxY + padding <= confirm.frame.minY - padding + 1 && code.frame.minY - padding >= top.frame.maxY - 1
    }
    for _ in 0..<10 where !isInSight() { _ = code.waitForNonExistence(timeout: 0.3) }
    XCTAssertTrue(isInSight() && code.isHittable, "\(look): code \(code.frame), bars \(top.frame), \(confirm.frame)")
  }
}
