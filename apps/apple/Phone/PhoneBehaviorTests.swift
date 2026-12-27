#if DEBUG
  import FactoryModel
  import FactoryStandIn
  import FactoryTheme
  import SwiftUI

  /// Behavioral tests on user-visible phone rules, executed in the simulator via `-runTests`
  /// and ready for a host-app test target (`await PhoneBehaviorTests.failures().isEmpty`).
  enum PhoneBehaviorTests {
    nonisolated private static let quick = 0.01
    private struct Failure: Error, CustomStringConvertible { let description: String }
    private static func expect(_ ok: Bool, _ msg: String) throws { if !ok { throw Failure(description: msg) } }
    private static func expectSome<T>(_ value: T?, _ msg: String) throws -> T {
      guard let value else { throw Failure(description: msg) }
      return value
    }

    private static func waitUntil(_ label: String, _ predicate: () async -> Bool) async throws {
      let deadline = ContinuousClock.now + .seconds(3)
      while await !predicate() {
        if ContinuousClock.now >= deadline { throw Failure(description: "timeout waiting for \(label)") }
        try? await Task.sleep(for: .milliseconds(5))
      }
    }

    private final class RecordingSource: FactorySource, @unchecked Sendable {
      let base: StandInSource
      var boardCalls = 0
      var queueCalls = 0
      var sent: [FactoryCommand] = []
      var saved: [FactoryCommand] = []
      var outcomes: [FactoryCommand.ID: CommandAnswer] = [:]
      var forgotten: [FactoryCommand.ID] = []
      var canForget = true
      var unsettledProblem: SourceProblem?
      var questionProblem: SourceProblem?
      var onQuestion: (() async -> Void)?
      var cardOverride: [ApprovalID: ApprovalCard] = [:]
      var queueOverride: TicketQueue?
      var detailProblem: SourceProblem?
      private var continuations: [UUID: AsyncStream<Void>.Continuation] = [:]

      init(_ scenario: Scenario = .everyday) { self.base = StandInSource(scenario, pace: quick) }

      var subscriberCount: Int { continuations.count }
      func emitChange() { for c in continuations.values { c.yield() } }

      func board() async throws(SourceProblem) -> Board {
        let answer = try await base.board()
        boardCalls += 1
        return answer
      }
      func approval(_ id: ApprovalID) async throws(SourceProblem) -> ApprovalCard {
        if let card = cardOverride[id] { return card }
        return try await base.approval(id)
      }
      func detail(of item: ItemID) async throws(SourceProblem) -> ItemDetail {
        if let detailProblem { throw detailProblem }
        return try await base.detail(of: item)
      }
      func queue(_ r: QueueRefresh) async throws(SourceProblem) -> TicketQueue {
        let answer = if let queueOverride { queueOverride } else { try await base.queue(r) }
        queueCalls += 1
        return answer
      }
      func changes() -> AsyncStream<Void> {
        let id = UUID()
        let (stream, continuation) = AsyncStream.makeStream(of: Void.self, bufferingPolicy: .bufferingNewest(1))
        continuations[id] = continuation
        continuation.onTermination = { [weak self] _ in
          Task { @MainActor in self?.continuations.removeValue(forKey: id) }
        }
        return stream
      }
      func takes(_ kind: FactoryCommand.Kind) -> Bool { base.takes(kind) }
      func question(for a: ApprovalID, digest d: Digest) async throws(SourceProblem) -> ApprovalQuestion {
        if let onQuestion { await onQuestion() }
        if let questionProblem { throw questionProblem }
        return try await base.question(for: a, digest: d)
      }
      func send(_ c: FactoryCommand) async throws(AnswerLost) -> CommandAnswer {
        sent.append(c)
        saved.append(c)
        let answer = try await base.send(c)
        outcomes[c.id] = answer
        return answer
      }
      func outcome(of c: FactoryCommand) async throws(SourceProblem) -> CommandAnswer? {
        if let answer = outcomes[c.id] { return answer }
        return try await base.outcome(of: c)
      }
      func unsettled() async throws(SourceProblem) -> [FactoryCommand] {
        if let unsettledProblem { throw unsettledProblem }
        return saved
      }
      func forget(_ c: FactoryCommand) async -> Bool {
        guard canForget else { return false }
        saved.removeAll { $0.id == c.id }
        forgotten.append(c.id)
        _ = await base.forget(c)
        return true
      }
    }

    private static func opened(_ scenario: Scenario = .everyday) async throws -> (RecordingSource, ScreenController<Board>, ApprovalController) {
      let src = RecordingSource(scenario)
      let board = ScreenController<Board>.board(src)
      await board.refresh()
      let summary = try expectSome(board.state.value?.approvals.first, "approval")
      return (src, board, ApprovalController(summary, board: board, src))
    }

    static func runAll() async -> Bool { await failures().isEmpty }

    static func failures() async -> [String] {
      let checks: [(String, () async throws -> Void)] = [
        // Findings 1, 8, 18: Done and refused results remain saved until OK; withdrawal waits for OK first.
        ("commandResultsStayUntilOKAndWithdrawRequiresOK", {
          let (src, _, ctrl) = try await opened(.everyday)
          await ctrl.card.refresh()
          await ctrl.prepare()
          try expect(await ctrl.approve(), "approve sent")
          let approvedID = try expectSome(src.sent.last?.id, "approve id")
          guard case .done = ctrl.command.state else { throw Failure(description: "expected done") }
          try expect(src.saved.map(\.id) == [approvedID] && src.forgotten.isEmpty, "retained before OK")
          let cardAfterApprove = try expectSome(ctrl.card.state.value, "card after approve")
          try expect(!ctrl.canWithdraw && !ctrl.offers(.withdraw(ctrl.id, digest: ctrl.digest)), "withdraw off before OK")
          try expect(ApprovalPresentation.needsAckBeforeWithdraw(card: cardAfterApprove, approval: ctrl), "explains OK needed before withdraw")
          try expect(await !ctrl.withdraw(), "withdraw refused before OK")

          let reopened = CommandController(src, about: .approval(ctrl.id))
          await reopened.ask()
          guard case .done(let recovered) = reopened.state, recovered.id == approvedID else {
            throw Failure(description: "unacknowledged result recovered on reopen")
          }

          ctrl.command.dismiss()
          await ctrl.command.ask()
          try expect(src.forgotten == [approvedID] && src.saved.isEmpty, "forgotten only after OK")
          try expect(ctrl.canWithdraw && !ApprovalPresentation.needsAckBeforeWithdraw(card: cardAfterApprove, approval: ctrl), "withdraw offered after OK")
          try expect(await ctrl.withdraw(), "withdraw sent after OK")
          let withdrawID = try expectSome(src.sent.last?.id, "withdraw id")
          guard case .done = ctrl.command.state else { throw Failure(description: "withdraw done") }
          try expect(!src.forgotten.contains(withdrawID), "withdraw retained before OK")
          ctrl.command.dismiss()
          await ctrl.command.ask()
          try expect(src.forgotten.contains(withdrawID) && CommandBannerModel.from(ctrl.command.state) == nil, "withdraw cleared on OK")

          let (refSrc, _, refCtrl) = try await opened(.refused)
          await refCtrl.card.refresh()
          try expect(await refCtrl.reject(reason: "Bad migration"), "refused reject sent")
          let refusedID = try expectSome(refSrc.sent.last?.id, "refused id")
          guard case .refused = refCtrl.command.state else { throw Failure(description: "expected refused") }
          let refBanner = CommandBannerModel.from(refCtrl.command.state)
          try expect(refBanner?.tone == .danger && refBanner?.canAcknowledge == true && refSrc.forgotten.isEmpty, "refusal retained before OK")
          refCtrl.command.dismiss()
          await refCtrl.command.ask()
          try expect(refSrc.forgotten == [refusedID] && refCtrl.command.state == .ready, "refusal forgotten on OK")
        }),

        // Findings 2, 7: Obsolete Resume/Cancel confirmations close when facts change, and Cancel warns about published work.
        ("obsoleteItemConfirmationClosesAndCancelExplainsPublishedWork", {
          let src = RecordingSource(.everyday)
          let board = ScreenController<Board>.board(src)
          let queue = ScreenController<TicketQueue>.queue(src)
          await board.refresh(); await queue.refresh()
          let stopped = try expectSome(board.state.value?.item("item-35"), "stopped item-35")
          let cmd = CommandController(src, about: .item("item-35"))
          let cancelSheet = ItemConfirmation(kind: .cancel, itemID: stopped.id, ticket: stopped.ticket, title: stopped.title, facts: stopped.record.facts)
          let resumeSheet = ItemConfirmation(kind: .resume, itemID: stopped.id, ticket: stopped.ticket, title: stopped.title, facts: stopped.record.facts)
          try expect(cancelSheet.closureReason(command: cmd, board: board, queue: queue) == nil, "cancel valid while stopped")
          try expect(resumeSheet.closureReason(command: cmd, board: board, queue: queue) == nil, "resume valid while stopped")

          // Another device resumes the stopped run: cancel is still an item offer, so fact-binding must catch the change.
          _ = try await src.base.send(FactoryCommand(.resume("item-35")))
          await board.refresh()
          let cancelClosed = cancelSheet.closureReason(command: cmd, board: board, queue: queue)
          try expect(cancelClosed?.contains("changed while you were confirming") == true, "cancel closes when stopped run resumes")
          try expect(resumeSheet.closureReason(command: cmd, board: board, queue: queue) != nil, "resume closes when already resumed")
          try expect(await !cmd.send(.resume("item-35"), board, queue), "stale resume not sent")

          try expect(ItemConfirmation.cancelWarning.contains("remaining work") && ItemConfirmation.cancelWarning.contains("cannot undo"), "cancel explains remaining work and published changes")
          try expect(!ItemConfirmation.cancelWarning.contains("Nothing will ship"), "cancel makes no false promise")
        }),

        // Findings 3, 11, 18: Start resolves live queue by key, blocks on open project work or bad tracker answers, and verifies new item.
        ("startUsesLiveQueueBlocksOnOpenWorkAndClosesObsoleteSheet", {
          let openSrc = RecordingSource(.everyday)
          let openBoard = ScreenController<Board>.board(openSrc)
          let openQueue = ScreenController<TicketQueue>.queue(openSrc)
          await openBoard.refresh(); await openQueue.refresh()
          let openCmd = CommandController(openSrc, about: .ticket("LIB-51"))
          try expect(!openCmd.offers(.start("LIB-51"), openBoard, openQueue), "blocked when project has open work")
          let holdText = try expectSome(openCmd.startHold(of: "LIB-51", openBoard, openQueue)?.text, "open work hold")
          try expect(holdText.contains("LIB-42") || holdText.contains("not closed yet"), "names blocking open work")

          let src = RecordingSource(.nothingOpen)
          let board = ScreenController<Board>.board(src)
          let queue = ScreenController<TicketQueue>.queue(src)
          await board.refresh(); await queue.refresh()
          let baseQueue = try expectSome(queue.state.value, "queue")
          let baseAnswer = try expectSome(baseQueue.answer, "answer")
          let ticket = try expectSome(baseAnswer.tickets.first { $0.key == "LIB-51" }, "LIB-51")
          let cmd = CommandController(src, about: .ticket("LIB-51"))
          let sheet = StartConfirmation(ticketKey: ticket.key, title: ticket.title, project: board.state.value?.project)
          try expect(sheet.closureReason(command: cmd, board: board, queue: queue) == nil, "initially valid")

          // 1. Ticket title changes in refreshed queue -> confirmation closes.
          let renamed = baseAnswer.tickets.map { t in
            t.key == "LIB-51" ? TicketQueue.Ticket(key: t.key, title: "Changed scope", url: t.url, isStarted: false, priority: t.priority, createdAt: t.createdAt, isReady: true, dependsOn: []) : t
          }
          src.queueOverride = TicketQueue(answer: .init(at: baseAnswer.at, tickets: renamed, isComplete: true), failure: nil, isAsking: false, canRefreshFrom: nil)
          await queue.refresh()
          try expect(sheet.closureReason(command: cmd, board: board, queue: queue)?.contains("changed") == true, "closes on changed ticket facts")

          // 2. Recent HTTP answer carrying a tracker failure -> start rejected.
          src.queueOverride = TicketQueue(answer: baseAnswer, failure: .init(at: Date(), reason: "rate_limited"), isAsking: false, canRefreshFrom: nil)
          await queue.refresh()
          try expect(!cmd.offers(.start("LIB-51"), board, queue) && sheet.closureReason(command: cmd, board: board, queue: queue) != nil, "rejects failed tracker answer")
          try expect(await !cmd.send(.start("LIB-51"), board, queue), "failed tracker never sends start")

          // 3. Ticket disappears from refreshed queue -> notListed.
          src.queueOverride = TicketQueue(answer: .init(at: baseAnswer.at, tickets: baseAnswer.tickets.filter { $0.key != "LIB-51" }, isComplete: true), failure: nil, isAsking: false, canRefreshFrom: nil)
          await queue.refresh()
          try expect(cmd.startHold(of: "LIB-51", board, queue) == .notListed, "missing ticket is notListed")

          // 4. Restore clean queue and start LIB-51 -> done and creates open work blocking next ticket.
          src.queueOverride = nil
          await queue.refresh()
          try expect(await cmd.send(.start("LIB-51"), board, queue), "start sent")
          guard case .done = cmd.state else { throw Failure(description: "start must be done, not refused") }
          await board.refresh(); await queue.refresh()
          try expect(board.state.value?.openWork.contains { $0.ticket == "LIB-51" } == true, "board has started LIB-51")
          let nextCmd = CommandController(src, about: .ticket("LIB-52"))
          try expect(!nextCmd.offers(.start("LIB-52"), board, queue), "second start blocked by new open item")
        }),

        // Finding 4: Denied, expired, withdrawn, voided and unknown requests never appear approved.
        ("nonApprovedClosuresNeverLookApproved", {
          try expect(ApprovalPresentation.endChip(.approved) == ("Approved", .success), "approved green")
          try expect(ApprovalPresentation.endChip(.used) == ("Approved", .success), "used green")
          for nonYes: ApprovalEnd in [.denied, .expired, .withdrawn, .voided, .unknown] {
            let chip = ApprovalPresentation.endChip(nonYes)
            try expect(chip.title != "Approved" && chip.tone == .neutral, "non-yes \(nonYes) neutral")
            let pres = ApprovalPresentation.forState(standing: .closedElsewhere(nonYes), card: nil)
            try expect(pres.dockTone == .neutral && pres.dockNote == nonYes.text, "dock preserves \(nonYes) outcome")
          }
          let (_, _, ctrl) = try await opened(.everyday)
          await ctrl.card.refresh()
          let pendingCard = try expectSome(ctrl.card.state.value, "pending card")
          let rejectDone = CommandState.done(FactoryCommand(.reject(ctrl.id, digest: ctrl.digest, reason: "No")))
          let postRejectChip = ApprovalPresentation.cardChip(pendingCard, commandState: rejectDone)
          try expect(postRejectChip.title == "Rejected" && postRejectChip.tone == .neutral, "post-reject chip is Rejected, not Approved")
        }),

        // Finding 5: Debug automation is allowed exclusively for an explicitly selected StandInSource.
        ("debugAutomationAllowedOnlyForSelectedStandIn", {
          let standIn = StandInSource(.everyday, pace: quick)
          let nonStandIn = RecordingSource(.everyday)
          try expect(!PhoneLaunchOptions.allowsAutomation(for: nonStandIn, scenario: .everyday), "non-stand-in blocked even with scenario")
          try expect(!PhoneLaunchOptions.allowsAutomation(for: standIn, scenario: nil), "stand-in blocked without launch scenario")
          try expect(PhoneLaunchOptions.allowsAutomation(for: standIn, scenario: .everyday), "explicit stand-in allowed")
        }),

        // Findings 6, 13, 14: Step presentation extracts repository, branch/PR destination, Target revision (never Branch), warnings, and withdraw follow-up.
        ("approvalDisclosesRepositoryDestinationsTargetRevisionWarningsAndWithdrawNext", {
          let shaA = "9d1f0c7be24a5a3f60c8d2e1b7a4968035fce812"
          let shaB = "7be24a5a3f60c8d2e1b7a4968035fce8129d1f0c"
          let steps: [ApprovalCard.Step] = [
            .init(id: "push", action: ApprovalCard.Step.words("git_push"), target: "github-main acme/library-map:refs/heads/work/41", revision: shaA, commit: shaB, conditions: []),
            .init(id: "open", action: ApprovalCard.Step.words("open_pr"), target: "github-main acme/library-map:work/41->main", revision: shaB, commit: shaB, conditions: []),
            .init(id: "merge", action: ApprovalCard.Step.words("merge"), target: "github-main acme/library-map#119", revision: shaA, commit: shaB, conditions: [ApprovalCard.Step.words("ci_green")]),
          ]
          let would = [
            "PUBLISH THE TICKET'S CODE OR ADDRESS. Everyone who can read the repository could then read it.",
            "  Pull request title mentions LIB-41",
            "Files changed: 1",
          ].joined(separator: "\n")
          let card = ApprovalCard(id: "a-1", digest: "sha256:00", title: "Test", end: nil, isDecidable: true, critical: .notCritical, would: would, isUntrusted: true, steps: steps, evidence: [], change: .none)
          let rows = StepPresentation.rows(for: card.steps, lines: card.lines)
          try expect(rows.count == 3 && rows.allSatisfy { $0.repository == "acme/library-map" }, "repository extracted")
          try expect(rows[0].destination == "branch work/41" && rows[0].targetRevision == "9d1f0c7be24a", "push branch and target revision")
          try expect(rows[1].destination == "work/41 → main", "open PR head and base branch")
          try expect(rows[2].destination == "pull request #119 → main" && rows[2].conditions == ["all required checks have passed"], "merge PR destination and conditions")
          try expect(card.warnings.contains { $0.text.contains("PUBLISH THE TICKET'S CODE OR ADDRESS") }, "disclosure warning included on confirmation")
          try expect(ApprovalPresentation.withdrawConsequence.contains("asks again") && ApprovalPresentation.withdrawConsequence.contains("only you can approve"), "withdraw explains replacement request")
        }),

        // Findings 9, 12: Confirmation disables/closes when change becomes unreadable or prepare finishes late; questionProblem uses textOnce; codes use SecureField and clear on every exit.
        ("approvalConfirmationRechecksEligibilityLatePrepareAndClearsSecureCode", {
          let (src, _, ctrl) = try await opened(.code)
          await ctrl.card.refresh()
          await ctrl.prepare()
          let initialCard = try expectSome(ctrl.card.state.value, "card")
          let sheet = DecisionConfirmation(kind: .approve(.code), approvalID: ctrl.id, facts: .init(initialCard))
          try expect(!sheet.isReadyToSend(approval: ctrl, code: "   ", reason: ""), "disabled without code")
          try expect(sheet.isReadyToSend(approval: ctrl, code: "123456", reason: ""), "enabled with code while readable")

          // Card refresh loses readable change while standing remains .open.
          let unreadable = ApprovalCard(
            id: initialCard.id, digest: initialCard.digest, title: initialCard.title, end: nil,
            isDecidable: true, critical: initialCard.critical, would: "Files changed: 1",
            isUntrusted: false, steps: initialCard.steps, evidence: initialCard.evidence, change: .unreadable)
          src.cardOverride[ctrl.id] = unreadable
          await ctrl.card.refresh()
          try expect(ctrl.standing == .open && !ctrl.canApprove, "standing open while approve off")
          try expect(!sheet.isReadyToSend(approval: ctrl, code: "123456", reason: ""), "confirm disabled when change unreadable")
          try expect(sheet.closureReason(approval: ctrl)?.contains("change can no longer be read") == true, "sheet closes and explains unreadable change")

          // Late prepare finishing after eligibility disappears leaves question nil and offers false.
          let (lateSrc, _, lateCtrl) = try await opened(.everyday)
          await lateCtrl.card.refresh()
          let lateCard = try expectSome(lateCtrl.card.state.value, "late card")
          lateSrc.onQuestion = {
            lateSrc.cardOverride[lateCtrl.id] = ApprovalCard(
              id: lateCard.id, digest: lateCard.digest, title: lateCard.title, end: nil, isDecidable: true,
              critical: lateCard.critical, would: "Files changed: 1", isUntrusted: false, steps: lateCard.steps,
              evidence: lateCard.evidence, change: .unreadable)
            await lateCtrl.card.refresh()
          }
          await lateCtrl.prepare()
          try expect(lateCtrl.question == nil && !lateCtrl.offers(.approve(lateCtrl.id, digest: lateCtrl.digest, code: nil)), "late prepare rejected")

          // questionProblem uses textOnce (never promises automatic retries).
          let (errSrc, _, errCtrl) = try await opened(.everyday)
          await errCtrl.card.refresh()
          errSrc.questionProblem = .offline
          await errCtrl.prepare()
          try expect(errCtrl.questionProblem?.textOnce.contains("keeps trying") == false, "questionProblem uses textOnce")

          // Secure code draft clears on dismiss, re-prepare, and send.
          var draft = CodeFieldDraft()
          try expect(draft.isSecure, "code uses SecureField")
          draft.code = "123456"; draft.dismiss(); try expect(draft.code.isEmpty, "cleared on dismiss")
          draft.code = "654321"; draft.beginPreparation(); try expect(draft.code.isEmpty, "cleared before prepare")
          draft.code = " 123456 "; try expect(draft.takeForSend() == "123456" && draft.code.isEmpty, "cleared on send")
        }),

        // Finding 10: Stale review shows staleNote and withholds green "No objection" verdict.
        ("staleReviewShowsStaleNoteAndWithholdsGreenVerdict", {
          let now = Date()
          let detail = try await StandInSource(.everyday, pace: quick).detail(of: "item-42")
          let fresh = ReviewVerdictBadge.make(verdict: .known(.approve), detailState: .fresh(detail, readAt: now))
          try expect(fresh.tone == .success && fresh.text == "No objection" && fresh.staleNote == nil, "fresh approve green")
          let staleState = ScreenState<ItemDetail>.stale(detail, readAt: now.addingTimeInterval(-300), problem: .offline)
          let stale = ReviewVerdictBadge.make(verdict: .known(.approve), detailState: staleState)
          try expect(stale.tone == .neutral && stale.text == "Last known: No objection" && stale.staleNote == staleState.staleNote, "stale withholds green and carries staleNote")
        }),

        // Findings 15, 18: Owner-facing strings never show bare internal codes; Resume and Cancel verify done state and updated board items.
        ("noInternalCodesAndResumeCancelVerifyResultingBoardItems", {
          let failure = TicketQueue.Failure(at: Date(), reason: "rate_limited")
          try expect(failure.text != "rate_limited" && !failure.text.contains("rate_limited"), "tracker failure translated")
          try expect(!Refusal.other(code: "no_stopped_run").text.contains("no_stopped_run"), "no_stopped_run translated")
          let fallbackRefusal = Refusal.other(code: "custom_internal_code").text
          try expect(fallbackRefusal != "custom_internal_code" && fallbackRefusal.contains("The factory refused it"), "unknown refusal wrapped in plain sentence")
          let unknownVerdict = ReviewVerdictBadge.make(verdict: .other("needs_changes"), detailState: .loading)
          try expect(!unknownVerdict.text.contains("needs_changes") && unknownVerdict.tone == .attention, "unknown verdict hides raw code")

          let src = RecordingSource(.everyday)
          let board = ScreenController<Board>.board(src)
          let queue = ScreenController<TicketQueue>.queue(src)
          await board.refresh(); await queue.refresh()
          for item in board.state.value?.items ?? [] {
            try expect(item.status.now != "owner_cancelled" && !item.status.now.contains("ci_failed"), "item status uses plain-language description")
          }

          let resumeCmd = CommandController(src, about: .item("item-35"))
          try expect(await resumeCmd.send(.resume("item-35"), board, queue), "resume sent")
          guard case .done = resumeCmd.state else { throw Failure(description: "resume must be done, not refused") }
          await board.refresh()
          let resumed = try expectSome(board.state.value?.item("item-35"), "resumed item-35")
          try expect(resumed.status.attention == .working && !resumed.status.offers.contains(.resume), "item-35 now working")

          let cancelCmd = CommandController(src, about: .item("item-38"))
          try expect(await cancelCmd.send(.cancel("item-38", reason: "Superseded"), board, queue), "cancel sent")
          guard case .done = cancelCmd.state else { throw Failure(description: "cancel must be done, not refused") }
          await board.refresh()
          let stopping = try expectSome(board.state.value?.item("item-38"), "stopping item-38")
          try expect(stopping.status.offers.isEmpty && (stopping.record.facts.state == .known(.stopping) || stopping.status.attention == .cancelled), "item-38 stopping with no offers")
          try await waitUntil("item-38 cancelled") {
            await board.refresh()
            return board.state.value?.item("item-38")?.status.attention == .cancelled
          }
        }),

        // Findings 16, 17: Accessibility sizes remove 3-line item title clamp; queue stays idle on Needs You tab and runs on Board tab.
        ("accessibilityUnclampsTitlesAndHiddenBoardQueueStaysIdle", {
          try expect(NeedsYouSummary.titleLineLimit(for: .large) == 3, "standard text clamps at 3 lines")
          try expect(NeedsYouSummary.titleLineLimit(for: .accessibility1) == nil && NeedsYouSummary.titleLineLimit(for: .accessibility5) == nil, "accessibility sizes unclamped")

          let sampleTicket = try expectSome(try await StandInSource(.everyday, pace: quick).queue(.whenOld).answer?.tickets.first, "sample ticket")
          try expect(!PhoneRootView.shouldRunQueue(isBackground: false, selectedTab: .needsYou, needsYouPath: []), "idle on Needs you")
          try expect(PhoneRootView.shouldRunQueue(isBackground: false, selectedTab: .board, needsYouPath: []), "runs on Board tab")
          try expect(PhoneRootView.shouldRunQueue(isBackground: false, selectedTab: .needsYou, needsYouPath: [.ticket(sampleTicket)]), "runs for ticket route")
          try expect(!PhoneRootView.shouldRunQueue(isBackground: true, selectedTab: .board, needsYouPath: []), "paused in background")

          let src = RecordingSource(.everyday)
          let board = ScreenController<Board>.board(src)
          let queue = ScreenController<TicketQueue>.queue(src)
          let boardTask = Task { await board.run() }
          try await waitUntil("initial board") { src.boardCalls >= 1 && src.subscriberCount >= 1 }
          src.emitChange()
          try await waitUntil("second board") { src.boardCalls >= 2 }
          try expect(src.queueCalls == 0, "queue never polled while Needs you tab is active")

          let queueTask = Task { await queue.run() }
          try await waitUntil("initial queue") { src.queueCalls >= 1 && src.subscriberCount >= 2 }
          queueTask.cancel()
          _ = await queueTask.result
          try await waitUntil("queue unsubscribed") { src.subscriberCount == 1 }
          let countAfterLeavingBoard = src.queueCalls
          src.emitChange()
          try await waitUntil("third board") { src.boardCalls >= 3 }
          try expect(src.queueCalls == countAfterLeavingBoard, "queue stops polling after leaving Board tab")
          boardTask.cancel()
          _ = await boardTask.result
        }),

        // Core stale, inbox, lost-answer, unreadable-notes, dependency, and 20k-line diff invariants.
        ("staleInboxLostAnswerAndDiffInvariantsHold", {
          let now = Date()
          let board = try await StandInSource(.everyday, pace: quick).board()
          let stale = ScreenState<Board>.stale(board, readAt: now.addingTimeInterval(-300), problem: nil)
          try expect(StaleNotice.forState(stale)?.message == stale.staleNote, "exact staleNote")
          let clear = try await StandInSource(.nobodyNeeded, pace: quick).board()
          try expect(NeedsYouSummary.from(.stale(clear, readAt: now, problem: .offline))?.kind == .staleAllClear(asOf: now), "stale not allClear")
          let unknown = try await StandInSource(.inboxUnknown, pace: quick).board()
          try expect(NeedsYouSummary.from(.fresh(unknown, readAt: now))?.kind == .inboxUnknown, "unknown inbox")

          let (lostSrc, _, lostCtrl) = try await opened(.answerLost)
          await lostCtrl.card.refresh()
          _ = await lostCtrl.reject(reason: "Not ready")
          try expect(lostCtrl.standing == .unsettled, "standing unsettled")
          let banner = CommandBannerModel.from(lostCtrl.command.state)
          try expect(banner?.canAsk == true && banner?.canStopAsking == true && banner?.canAcknowledge == false, "ask + stop asking")
          lostSrc.canForget = false
          try expect(await !lostCtrl.command.giveUp() && lostCtrl.standing == .unsettled, "failed forget keeps unsettled")
          lostSrc.canForget = true
          try expect(await lostCtrl.command.giveUp() && lostCtrl.command.state == .ready, "giveUp clears once forgotten")

          let lockedSrc = RecordingSource(.everyday)
          lockedSrc.unsettledProblem = .loginUnavailable
          let lockedBoard = ScreenController<Board>.board(lockedSrc)
          await lockedBoard.refresh()
          let summary = try expectSome(lockedBoard.state.value?.approvals.first, "summary")
          let lockedCtrl = ApprovalController(summary, board: lockedBoard, lockedSrc)
          await lockedCtrl.card.refresh(); await lockedCtrl.command.ask()
          try expect(lockedCtrl.standing == .failed(.loginUnavailable) && !lockedCtrl.canApprove && !lockedCtrl.canReject, "unsettled error locks decisions")

          let huge = StandInSource(.hugeChange, pace: quick)
          guard case .shown(let big) = try await huge.approval(huge.board().approvals[0].id).change else { throw Failure(description: "huge") }
          try expect(big.lines.count == 20_000 && big.fileCount == 41 && !big.bytes.isEmpty, "whole huge diff")
        }),
      ]

      var failed: [String] = []
      for (name, run) in checks {
        do { try await run(); print("PASS \(name)") }
        catch { let msg = "\(name): \(error)"; print("FAIL \(msg)"); failed.append(msg) }
      }
      print("PhoneBehaviorTests: \(checks.count - failed.count)/\(checks.count) passed")
      return failed
    }
  }
#endif
