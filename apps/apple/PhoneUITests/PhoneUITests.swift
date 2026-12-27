import XCTest

nonisolated final class PhoneUITests: XCTestCase {
  @MainActor private func launch(_ arguments: String...) -> XCUIApplication {
    continueAfterFailure = false
    let app = XCUIApplication()
    app.launchArguments = ["-recordPhone"] + arguments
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
    code.typeText("652931")
    let confirm = app.buttons["Confirm approval"]
    leaveAndReturn(app)
    XCTAssertTrue(app.staticTexts["Checking again…"].waitForExistence(timeout: 10))
    XCTAssertFalse(confirm.isEnabled)
    leaveAndReturn(app)
    XCTAssertTrue(confirm.wait(for: \.isEnabled, toEqual: true, timeout: 10))
    tap(confirm)
    let result = app.staticTexts["Decision recorded. Tap OK above to continue."]
    XCTAssertTrue(result.waitForExistence(timeout: 10))
    XCTAssertTrue(result.isHittable)
    let menu = app.buttons["Requests and results"]
    XCTAssertFalse(menu.exists)
    tap(app.buttons["Back to list"])
    tap(menu)
    let entry = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Approve request approval-41' AND label CONTAINS 'second factor'")).firstMatch
    tap(entry)
    tap(app.buttons["Open work item"])
    tap(menu)
    tap(entry)
    XCTAssertTrue(result.waitForExistence(timeout: 10))
  }

  @MainActor func testChangedRequestClosesTheSheetAndLeavesTheExplanation() {
    let app = launch()
    XCTAssertTrue(app.buttons["Find"].waitForExistence(timeout: 10))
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
