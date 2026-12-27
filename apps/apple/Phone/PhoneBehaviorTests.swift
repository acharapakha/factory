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

    private static func opened(_ scenario: Scenario) async throws -> (StandInSource, ScreenController<Board>, ApprovalController) {
      let src = StandInSource(scenario, pace: quick)
      let board = ScreenController<Board>.board(src)
      await board.refresh()
      let summary = try expectSome(board.state.value?.approvals.first, "approval")
      return (src, board, ApprovalController(summary, board: board, src))
    }

    private final class LockedNotesSource: FactorySource, @unchecked Sendable {
      let base: StandInSource
      init(_ base: StandInSource) { self.base = base }
      func board() async throws(SourceProblem) -> Board { try await base.board() }
      func approval(_ id: ApprovalID) async throws(SourceProblem) -> ApprovalCard { try await base.approval(id) }
      func detail(of item: ItemID) async throws(SourceProblem) -> ItemDetail { try await base.detail(of: item) }
      func queue(_ r: QueueRefresh) async throws(SourceProblem) -> TicketQueue { try await base.queue(r) }
      func changes() -> AsyncStream<Void> { base.changes() }
      func takes(_ kind: FactoryCommand.Kind) -> Bool { base.takes(kind) }
      func question(for a: ApprovalID, digest d: Digest) async throws(SourceProblem) -> ApprovalQuestion { try await base.question(for: a, digest: d) }
      func send(_ c: FactoryCommand) async throws(AnswerLost) -> CommandAnswer { try await base.send(c) }
      func outcome(of c: FactoryCommand) async throws(SourceProblem) -> CommandAnswer? { try await base.outcome(of: c) }
      func unsettled() async throws(SourceProblem) -> [FactoryCommand] { throw .loginUnavailable }
      func forget(_ c: FactoryCommand) async -> Bool { await base.forget(c) }
    }

    static func runAll() async -> Bool {
      let checks: [(String, () async throws -> Void)] = [
        ("staleNoticeUsesCoreStaleNoteAndDropsOffers", {
          let now = Date()
          let board = try await StandInSource(.everyday, pace: quick).board()
          let stale = ScreenState<Board>.stale(board, readAt: now.addingTimeInterval(-300), problem: nil)
          let notice = StaleNotice.forState(stale)
          try expect(notice?.message == stale.staleNote && notice?.message.contains("Last known at") == true, "exact staleNote")
          try expect(notice?.message.contains("Data is") == false, "no broken age sentence")
          try expect(StaleNotice.forState(ScreenState<Board>.fresh(board, readAt: now)) == nil, "fresh nil")
          let stopped = try expectSome(board.item("item-35"), "stopped")
          try expect(!stopped.status.offers.isEmpty && stopped.status(in: stale).offers.isEmpty, "stale drops offers")
        }),
        ("staleOrUnknownInboxNeverShowsAllClear", {
          let now = Date()
          let clear = try await StandInSource(.nobodyNeeded, pace: quick).board()
          try expect(NeedsYouSummary.from(.fresh(clear, readAt: now))?.kind == .allClear, "fresh clear")
          try expect(NeedsYouSummary.from(.stale(clear, readAt: now, problem: .offline))?.kind == .staleAllClear(asOf: now), "stale not allClear")
          let unknown = try await StandInSource(.inboxUnknown, pace: quick).board()
          try expect(NeedsYouSummary.from(.fresh(unknown, readAt: now))?.kind == .inboxUnknown, "unknown inbox")
        }),
        ("approveStaysInBannerUntilOKAndSupportsWithdraw", {
          let (_, _, ctrl) = try await opened(.everyday)
          await ctrl.card.refresh()
          try expect(ctrl.canApprove && !ctrl.canWithdraw, "initial approve eligibility")
          await ctrl.prepare()
          try expect(await ctrl.approve(), "approve sent")
          try expect(ctrl.standing == .decided && !ctrl.canWithdraw, "withdraw waits for OK")
          let doneBanner = CommandBannerModel.from(ctrl.command.state)
          try expect(doneBanner?.tone == .success && doneBanner?.canAcknowledge == true, "stays in banner until OK")
          ctrl.command.dismiss()
          try expect(ctrl.canWithdraw, "withdrawable after OK")
          try expect(await ctrl.withdraw(), "withdraw sent")
          try expect(!ctrl.canWithdraw, "withdrawn once")
          let withdrawBanner = CommandBannerModel.from(ctrl.command.state)
          try expect(withdrawBanner?.tone == .success && withdrawBanner?.canAcknowledge == true, "withdraw stays until OK")
          ctrl.command.dismiss()
          try expect(CommandBannerModel.from(ctrl.command.state) == nil, "dismissed on OK")
        }),
        ("rejectWithReasonEndsItemAndStaysUntilOK", {
          let (src, _, ctrl) = try await opened(.everyday)
          await ctrl.card.refresh()
          try expect(await ctrl.reject(reason: "Wrong approach"), "reject sent")
          try expect(ctrl.standing == .decided && CommandBannerModel.from(ctrl.command.state)?.canAcknowledge == true, "reject stays until OK")
          let ended = try expectSome(try await src.board().item("item-41"), "rejected item")
          try expect(ended.status.attention == .cancelled, "item cancelled after reject")
        }),
        ("startResumeAndCancelFollowFactoryEligibility", {
          let openSrc = StandInSource(.everyday, pace: quick)
          let openBoard = ScreenController<Board>.board(openSrc)
          let openQueue = ScreenController<TicketQueue>.queue(openSrc)
          await openBoard.refresh(); await openQueue.refresh()
          let openCmd = CommandController(openSrc, about: .ticket("LIB-51"))
          try expect(!openCmd.offers(.start("LIB-51"), openBoard, openQueue), "blocked by open work")

          let src = StandInSource(.nothingOpen, pace: quick)
          let board = ScreenController<Board>.board(src)
          let queue = ScreenController<TicketQueue>.queue(src)
          await board.refresh(); await queue.refresh()
          let startCmd = CommandController(src, about: .ticket("LIB-51"))
          try expect(startCmd.offers(.start("LIB-51"), board, queue), "ready startable")
          try expect(!startCmd.offers(.start("LIB-48"), board, queue), "blocked not startable")
          try expect(await startCmd.send(.start("LIB-51"), board, queue), "start sent")
          await board.refresh(); await queue.refresh()
          try expect(CommandBannerModel.from(startCmd.state)?.canAcknowledge == true, "start stays until OK")
          startCmd.dismiss()
          try expect(!startCmd.offers(.start("LIB-51"), board, queue), "started ticket not startable twice")

          let itemCmd = CommandController(openSrc, about: .item("item-35"))
          try expect(await itemCmd.send(.resume("item-35"), openBoard, openQueue), "resume sent")
          try expect(CommandBannerModel.from(itemCmd.state)?.canAcknowledge == true, "resume stays until OK")
          itemCmd.dismiss()

          let cancelCmd = CommandController(openSrc, about: .item("item-38"))
          try expect(await cancelCmd.send(.cancel("item-38", reason: "No longer needed"), openBoard, openQueue), "cancel sent")
          try expect(CommandBannerModel.from(cancelCmd.state)?.canAcknowledge == true, "cancel stays until OK")
        }),
        ("lostAnswerShowsStopAskingAndUnsettledProblemLocksDecisions", {
          let (_, _, ctrl) = try await opened(.answerLost)
          await ctrl.card.refresh(); await ctrl.reject(reason: "Not ready")
          try expect(ctrl.standing == .unsettled, "standing unsettled")
          let banner = CommandBannerModel.from(ctrl.command.state)
          try expect(banner?.tone == .attention && banner?.canAsk == true && banner?.canStopAsking == true && banner?.canAcknowledge == false, "ask + stop asking, never success")
          try expect(await ctrl.command.giveUp() && ctrl.command.state == .ready, "giveUp returns Bool and clears")

          let locked = LockedNotesSource(StandInSource(.everyday, pace: quick))
          let lockedBoard = ScreenController<Board>.board(locked)
          await lockedBoard.refresh()
          let summary = try expectSome(lockedBoard.state.value?.approvals.first, "summary")
          let lockedApproval = ApprovalController(summary, board: lockedBoard, locked)
          await lockedApproval.card.refresh()
          await lockedApproval.command.ask()
          try expect(lockedApproval.command.problem == .loginUnavailable, "command problem recorded")
          try expect(lockedApproval.standing == .failed(.loginUnavailable) && !lockedApproval.canApprove && !lockedApproval.canReject && !lockedApproval.canWithdraw, "problem locks decisions")
          try expect(CommandBannerModel.from(lockedApproval.command.state, problem: lockedApproval.command.problem)?.canAsk == true, "problem banner offers retry")
        }),
        ("noCodesInWordsAndDigestMatchesChange", {
          let src = StandInSource(.everyday, pace: quick)
          let approvals = try await src.board().approvals
          let card = try await src.approval(approvals[0].id)
          let otherCard = try await src.approval(approvals[1].id)
          try expect(card.steps.allSatisfy { !$0.action.contains("_") && $0.conditions.allSatisfy { !$0.contains("_") } }, "step texts are words")
          try expect(card.evidence.allSatisfy { !ApprovalPresentation.evidenceLabel($0.name).contains("_") }, "evidence labels have no underscore codes")
          guard case .shown(let change) = card.change, case .shown(let other) = otherCard.change else { throw Failure(description: "changes") }
          let review = try expectSome(try await src.detail(of: try expectSome(approvals[0].item, "item")).review, "review")
          try expect(review.isAbout(change) && !review.isAbout(other), "digest match")
        }),
        ("boardDependenciesAndDiffNoticesStayWhole", {
          let tickets = try await StandInSource(.everyday, pace: quick).queue(.whenOld).answer?.tickets ?? []
          let c = try expectSome(tickets.first { $0.dependsOn.contains { $0.state == .known(.cancelled) } }, "cancelled")
          let u = try expectSome(tickets.first { $0.dependsOn.contains { $0.state == .known(.unknown) } }, "unknown")
          try expect(BoardTicketGroups.dependencySentence(for: c)?.tone == .danger, "cancelled danger")
          try expect(BoardTicketGroups.dependencySentence(for: u)?.tone == .attention, "unknown attention")
          let everyday = StandInSource(.everyday, pace: quick)
          guard case .shown(let diff) = try await everyday.approval(everyday.board().approvals[0].id).change else { throw Failure(description: "shown") }
          try expect(diff.lines.filter { DiffLinePresentation.make($0).kind == .notice }.count == diff.writtenOut && diff.writtenOut > 0, "writtenOut")
          let huge = StandInSource(.hugeChange, pace: quick)
          guard case .shown(let big) = try await huge.approval(huge.board().approvals[0].id).change else { throw Failure(description: "huge") }
          try expect(big.lines.count == 20_000 && big.fileCount == 41, "whole huge")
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
