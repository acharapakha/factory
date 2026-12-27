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
    XCTAssertTrue(code.waitForExistence(timeout: 10))
    XCTAssertEqual(code.label, "One-time authenticator code")
    // Only the sheet's lines count. The page underneath also names this merge.
    let merge = app.staticTexts.matching(identifier: "confirmation-line")
      .matching(NSPredicate(format: "label CONTAINS 'method: squash'")).firstMatch
    XCTAssertTrue(merge.exists)
    code.tap()
    code.typeText("6529317")
    // Why: the keyboard covered the button, and a seventh digit went out with the code.
    let confirm = app.buttons["Confirm approval"]
    XCTAssertEqual((code.value as? String)?.count, 6)
    XCTAssertTrue(confirm.isHittable && confirm.isEnabled)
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
    // The result at the bottom may cover the middle of this large button.
    let work = app.buttons["Open work item"]
    XCTAssertTrue(work.waitForExistence(timeout: 10))
    work.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.1)).tap()
    tap(menu)
    tap(entry)
    XCTAssertTrue(result.waitForExistence(timeout: 10))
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
    XCTAssertFalse(reason.exists)
  }

  /// Why: the refusal stood at the top of the page while the owner was at its end, so it looked as if nothing had happened.
  @MainActor func testRefusedCodeIsInSightWithoutScrolling() {
    let app = launch("-scenario", "code", "-open", "approval:approval-41")
    tap(app.buttons["Read the change"])
    XCTAssertTrue(app.buttons["Find"].waitForExistence(timeout: 10))
    tap(app.buttons["Back to request"])
    tap(app.buttons["Approve…"])
    let confirm = app.buttons["Confirm approval"]
    XCTAssertTrue(confirm.waitForExistence(timeout: 10))
    XCTAssertFalse(confirm.isEnabled)
    let code = app.secureTextFields.firstMatch
    for _ in 0..<6 where !(code.exists && code.isHittable) { app.swipeUp() }
    tap(code)
    code.typeText("111111")
    tap(confirm)
    let ok = app.buttons["OK"]
    XCTAssertTrue(ok.waitForExistence(timeout: 10))
    XCTAssertTrue(ok.isHittable)
    let refusal = app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'The code was refused'")).firstMatch
    XCTAssertTrue(refusal.exists && refusal.isHittable)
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
