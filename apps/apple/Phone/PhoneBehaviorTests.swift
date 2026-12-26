#if DEBUG
  import FactoryModel
  import FactoryStandIn
  import FactoryTheme
  import Foundation

  /// Behavioral tests on user-visible phone rules, executed inside the simulator app via `-runTests`.
  enum PhoneBehaviorTests {
    private static let quick = 0.01
    private struct Failure: Error, CustomStringConvertible { let description: String }
    private static func expect(_ ok: Bool, _ msg: String) throws { if !ok { throw Failure(description: msg) } }

    private static func opened(_ scenario: Scenario) async throws -> (ScreenController<Board>, ApprovalController) {
      let src = StandInSource(scenario, pace: quick)
      let board = ScreenController<Board>.board(src)
      await board.refresh()
      let summary = try expectSome(board.state.value?.approvals.first, "approval")
      return (board, ApprovalController(summary, board: board, src))
    }

    static func runAll() async -> Bool {
      let checks: [(String, () async throws -> Void)] = [
        ("staleOrUnknownInboxNeverShowsAllClear", {
          let now = Date()
          let clear = try await StandInSource(.nobodyNeeded, pace: quick).board()
          try expect(NeedsYouSummary.from(.fresh(clear, readAt: now))?.kind == .allClear, "fresh clear")
          try expect(NeedsYouSummary.from(.stale(clear, readAt: now, problem: .offline))?.kind == .staleAllClear(asOf: now), "stale not allClear")
          let unknown = try await StandInSource(.inboxUnknown, pace: quick).board()
          try expect(NeedsYouSummary.from(.fresh(unknown, readAt: now))?.kind == .inboxUnknown, "unknown inbox")
        }),
        ("staleNoticeUsesModelNoteAndItemStatusDropsOffers", {
          let now = Date()
          let board = try await StandInSource(.everyday, pace: quick).board()
          let staleState = ScreenState<Board>.stale(board, readAt: now.addingTimeInterval(-300), problem: nil)
          let notice = StaleNotice.forState(staleState, now: now)
          try expect(notice?.title.contains("5 min ago") == true && notice?.message.contains("Last known") == true, "age + staleNote")
          try expect(StaleNotice.forState(ScreenState<Board>.fresh(board, readAt: now), now: now) == nil, "fresh nil")
          let stopped = try expectSome(board.item("item-35"), "stopped item")
          try expect(!stopped.status.offers.isEmpty && stopped.status(in: staleState).offers.isEmpty, "stale drops offers")
        }),
        ("lostAnswerIsUnsettledAndOffersAskAndGiveUp", {
          let (_, ctrl) = try await opened(.answerLost)
          await ctrl.card.refresh(); await ctrl.reject(reason: "Not ready")
          try expect(ctrl.standing == .unsettled, "standing unsettled")
          let banner = CommandBannerModel.from(ctrl.command.state)
          try expect(banner?.tone == .attention && banner?.title == "Outcome unknown" && banner?.canAsk == true && banner?.canGiveUp == true, "unresolved banner")
          let ui = ApprovalPresentation.forState(standing: ctrl.standing, card: ctrl.card.state.value)
          try expect(ui.dockTone == .attention && ui.dockNote.contains("outcome unknown"), "dock unsettled")
        }),
        ("unreadableChangeDisablesApproveAndWarnsInDock", {
          let (_, ctrl) = try await opened(.changeUnreadable)
          await ctrl.card.refresh()
          let ui = ApprovalPresentation.forState(standing: ctrl.standing, card: ctrl.card.state.value)
          try expect(!ctrl.canApprove && ctrl.canReject && ui.dockTone == .danger && ui.dockNote.contains("approve is off") && ui.irreversibleWarning.contains("cannot be undone"), "unreadable")
        }),
        ("changedOrClosedRequestLocksDecision", {
          for (scenario, expected) in [(Scenario.changedWhileOpen, ApprovalController.Standing.changed), (.decidedElsewhere, .closedElsewhere)] {
            let (board, ctrl) = try await opened(scenario)
            let task = Task { async let b: Void = board.run(); async let c: Void = ctrl.run(); _ = await (b, c) }
            defer { task.cancel() }
            for _ in 0..<200 where ctrl.standing != expected { try? await Task.sleep(for: .milliseconds(10)) }
            let ui = ApprovalPresentation.forState(standing: ctrl.standing, card: ctrl.card.state.value)
            let phrase = expected == .changed ? "cannot be decided" : "Already closed"
            try expect(ctrl.standing == expected && !ctrl.canApprove && !ctrl.canReject && ui.dockNote.contains(phrase), "\(scenario)")
          }
        }),
        ("boardDependenciesFlagCancelledAndUnknown", {
          let tickets = try await StandInSource(.everyday, pace: quick).queue(.whenOld).answer?.tickets ?? []
          let groups = BoardTicketGroups(tickets)
          try expect(!groups.started.isEmpty && !groups.ready.isEmpty && !groups.blocked.isEmpty, "groups")
          let c = try expectSome(tickets.first { $0.dependsOn.contains { $0.state == .known(.cancelled) } }, "cancelled")
          let u = try expectSome(tickets.first { $0.dependsOn.contains { $0.state == .known(.unknown) } }, "unknown")
          let (cDep, uDep) = (BoardTicketGroups.dependencySentence(for: c), BoardTicketGroups.dependencySentence(for: u))
          try expect(cDep?.tone == .danger && cDep?.text.contains("cancelled") == true, "cancelled tone")
          try expect(uDep?.tone == .attention && uDep?.text.contains("unknown") == true, "unknown tone")
        }),
        ("diffPresentationFlagsWrittenOutLinesAndKeepsHugeChangeWhole", {
          let everyday = StandInSource(.everyday, pace: quick)
          guard case .shown(let diff) = try await everyday.approval(everyday.board().approvals[0].id).change else { throw Failure(description: "shown") }
          try expect(diff.lines.filter { DiffLinePresentation.make($0).kind == .notice }.count == diff.writtenOut && diff.writtenOut > 0, "writtenOut")
          let huge = StandInSource(.hugeChange, pace: quick)
          guard case .shown(let big) = try await huge.approval(huge.board().approvals[0].id).change else { throw Failure(description: "huge") }
          try expect(big.lines.count == 20_000 && big.fileCount == 41, "whole huge")
        }),
        ("reviewIsAboutDetectsMatchingAndEarlierChange", {
          let src = StandInSource(.everyday, pace: quick)
          let approvals = try await src.board().approvals
          let card = try await src.approval(approvals[0].id)
          let otherCard = try await src.approval(approvals[1].id)
          guard case .shown(let change) = card.change, case .shown(let other) = otherCard.change else { throw Failure(description: "changes") }
          let detail = try await src.detail(of: try expectSome(approvals[0].item, "item"))
          let review = try expectSome(detail.review, "review")
          try expect(review.isAbout(change) && !review.isAbout(other), "digest match")
        }),
      ]
      var passed = 0
      for (name, run) in checks {
        do { try await run(); print("PASS \(name)"); passed += 1 }
        catch { print("FAIL \(name): \(error)") }
      }
      print("PhoneBehaviorTests: \(passed)/\(checks.count) passed")
      return passed == checks.count
    }

    private static func expectSome<T>(_ value: T?, _ msg: String) throws -> T {
      guard let value else { throw Failure(description: msg) }
      return value
    }
  }
#endif
