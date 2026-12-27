#if DEBUG
  import FactoryModel
  import FactoryStandIn
  import FactoryTheme
  import SwiftUI
  import Synchronization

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

    /// A busy simulator has no room to draw in for a moment, and then there is no picture at all.
    private static func picture(_ content: some View, _ label: String) async throws -> Data {
      var drawn: Data?
      try await waitUntil(label) {
        drawn = ImageRenderer(content: content.frame(width: 8, height: 8)).uiImage?.pngData()
        return drawn != nil
      }
      return try expectSome(drawn, label)
    }

    private static func waitUntil(_ label: String, _ predicate: () async -> Bool) async throws {
      let deadline = ContinuousClock.now + .seconds(20)
      while await !predicate() {
        if ContinuousClock.now >= deadline { throw Failure(description: "timeout waiting for \(label)") }
        try? await Task.sleep(for: .milliseconds(5))
      }
    }

    @MainActor private final class RecordingSource: FactorySource {
      nonisolated let boardReads = BoardReads()
      let base: StandInSource
      var expectedCode: String?
      var boardCalls = 0
      var queueCalls = 0
      var sent: [FactoryCommand] = []
      var saved: [FactoryCommand] = []
      var outcomes: [FactoryCommand.ID: CommandAnswer] = [:]
      var forgotten: [FactoryCommand.ID] = []
      var canForget = true
      var unsettledProblem: SourceProblem?
      var questionProblem: SourceProblem?
      var holdQuestion = false, overlap = false, loseAnswer = false
      var cardProblem: SourceProblem?
      var question: CheckedContinuation<Void, Never>?
      var sending: CheckedContinuation<CommandAnswer, Never>?
      var holdSend = false
      var questions = 0, answered = 0
      var boardProblem: SourceProblem?
      var approved: ApprovalCard?
      var replacementRun: String?
      var cardOverride: [ApprovalID: ApprovalCard] = [:]
      var queueOverride: TicketQueue?
      var textOverride: TicketText?
      nonisolated private let streams = Mutex<[UUID: AsyncStream<Void>.Continuation]>([:])

      init(_ scenario: Scenario = .everyday) { self.base = StandInSource(scenario, pace: quick) }

      var subscriberCount: Int { streams.withLock { $0.count } }
      func emitChange() { streams.withLock { for c in $0.values { c.yield() } } }

      func board() async throws(SourceProblem) -> Board {
        if let boardProblem { throw boardProblem }
        let answer = try await base.board()
        boardCalls += 1
        guard approved != nil || replacementRun != nil else { return answer }
        var records = answer.items.map(\.record)
        if let replacementRun, let index = records.firstIndex(where: { $0.id == "item-35" }),
          let version = records[index].version {
          records[index].version = ItemVersion(revision: version.revision, stoppedRuns: [replacementRun])
        }
        return Board(project: answer.project, asOf: answer.asOf, records: records,
          hasOlder: false, approvals: approved == nil ? answer.approvals : [], knowsAllApprovals: true)
      }
      func approval(_ id: ApprovalID) async throws(SourceProblem) -> ApprovalCard {
        if let cardProblem { throw cardProblem }
        if let approved, approved.id == id { return approved }
        if let card = cardOverride[id] { return card }
        return try await base.approval(id)
      }
      func detail(of item: ItemID) async throws(SourceProblem) -> ItemDetail {
        return try await base.detail(of: item)
      }
      func queue(_ r: QueueRefresh) async throws(SourceProblem) -> TicketQueue {
        let answer = if let queueOverride { queueOverride } else { try await base.queue(r) }
        queueCalls += 1
        return answer
      }
      func text(of ticket: TicketKey) async throws(SourceProblem) -> TicketAnswer {
        if let textOverride { .text(textOverride) } else { try await base.text(of: ticket) }
      }
      nonisolated func changes() -> AsyncStream<Void> {
        let id = UUID()
        let (stream, continuation) = AsyncStream.makeStream(of: Void.self, bufferingPolicy: .bufferingNewest(1))
        streams.withLock { $0[id] = continuation }
        continuation.onTermination = { [weak self] _ in
          self?.streams.withLock { $0[id] = nil }
        }
        return stream
      }
      nonisolated func takes(_ kind: FactoryCommand.Kind) -> Bool { true }
      func question(for a: ApprovalID, digest d: Digest) async throws(SourceProblem) -> ApprovalQuestion {
        if questions != answered { overlap = true }
        questions += 1
        defer { answered += 1 }
        if holdQuestion {
          holdQuestion = false
          await withCheckedContinuation { question = $0 }
        }
        if let questionProblem { throw questionProblem }
        return try await base.question(for: a, digest: d)
      }
      func send(_ c: FactoryCommand) async throws(AnswerLost) -> CommandAnswer {
        sent.append(c)
        if holdSend { return await withCheckedContinuation { sending = $0 } }
        saved.append(c)
        if loseAnswer { throw AnswerLost() }
        // Keep the approval until the test takes it back, independent of the stand-in's clock.
        let answer: CommandAnswer
        if case .approve(let id, let digest, let code) = c.action {
          if let expectedCode, code != expectedCode { return .refused(.wrongCode) }
          approved = ApprovalCard(id: id, digest: digest, title: "Approved", end: .approved, isDecidable: false,
            critical: .notCritical, would: "", isUntrusted: false, steps: [], evidence: [], change: .none, isWithdrawable: true)
          answer = .done
        } else if case .withdraw(let id, let digest) = c.action, approved?.id == id, approved?.digest == digest {
          approved = nil
          answer = .done
        } else { answer = try await base.send(c) }
        outcomes[c.id] = answer
        return answer
      }
      func outcome(of c: FactoryCommand) async throws(SourceProblem) -> CommandAnswer? { outcomes[c.id] }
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

    /// The UI tests tap the real screens. Only the factory and its changes are under test control.
    struct RecordedRoot: View {
      let appearance: FactoryAppearance
      @Environment(\.scenePhase) private var phase
      @State private var desk = FactoryDesk(RecordingSource(.code))
      @State private var navigation = PhoneNavigation()

      var body: some View {
        PhoneRootView(desk: desk, appearance: appearance, navigation: navigation)
          .task {
            guard let source = desk.source as? RecordingSource else { return }
            // Let the made-up factory verify the code that actually reached send.
            source.expectedCode = "652931"
            if CommandLine.arguments.contains("-boardTest") {
              let ticket = TicketQueue.Ticket(key: "LIB-51", title: "Check opening times", url: nil, isStarted: false,
                priority: .known(.high), createdAt: .now, isReady: false,
                dependsOn: [.init(key: "LIB-12", state: .other("new_tracker_state"))])
              source.queueOverride = TicketQueue(answer: .init(at: .now, tickets: [ticket], isComplete: true),
                failure: nil, isAsking: false, canRefreshFrom: nil)
              navigation.selectedTab = .board
            } else {
              await desk.board.refresh()
              navigation.path(.needsYou, desk: desk).wrappedValue = [.approval("approval-41")]
              if CommandLine.arguments.contains("-lostProject") {
                source.boardProblem = .gone
                await desk.refresh()
                source.boardProblem = nil
                return
              }
            }
            // As from a real factory. A slow machine needs more than a minute for a test, and by then the page would be old.
            while (try? await Task.sleep(for: .seconds(5))) != nil { source.emitChange() }
          }
          .onChange(of: phase) {
            guard phase == .background, let source = desk.source as? RecordingSource,
              let card = desk.approval("approval-41")?.card.state.value else { return }
            if desk.confirmation?.what == .command(.approve) {
              source.cardProblem = source.cardProblem == nil ? .offline : nil
              return
            }
            source.cardOverride[card.id] = ApprovalCard(id: card.id, digest: "different", title: card.title,
              end: nil, isDecidable: true, critical: card.critical, would: "", isUntrusted: false,
              steps: [], evidence: [], change: card.change)
          }
      }
    }

    @Observable fileprivate final class Scene {
      var phase = ScenePhase.active
    }
    private struct TestScene: View {
      let scene: Scene
      let root: PhoneRootView
      var body: some View { root.environment(\.scenePhase, scene.phase) }
    }

    private static func opened(_ scenario: Scenario = .everyday, navigation: PhoneNavigation = PhoneNavigation()) async throws
      -> (RecordingSource, FactoryDesk, ApprovalController)
    {
      let src = RecordingSource(scenario)
      let desk = FactoryDesk(src)
      await desk.board.refresh()
      let summary = try expectSome(desk.board.state.value?.approvals.first, "approval")
      navigation.path(.needsYou, desk: desk).wrappedValue = [.approval(summary.id)]
      let ctrl = try expectSome(desk.approval(summary.id), "open request")
      await ctrl.card.refresh()
      return (src, desk, ctrl)
    }

    /// `reading` stands for the sheet, which says so when all of an approval was on the screen.
    private static func confirm(
      _ desk: FactoryDesk, _ kind: FactoryCommand.Kind, _ subject: PhoneRoute, reading: Bool = true
    ) async throws -> Confirmation {
      desk.confirm(.command(kind), about: subject)
      try await waitUntil("question") { desk.confirmation?.readiness != .asking }
      if reading, let id = desk.confirmation?.id { desk.hasShownAll(id) }
      return try expectSome(desk.confirmation, "confirmation for \(kind)")
    }

    private static func mount(_ content: some View) throws -> UIWindow {
      let scene = try expectSome(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first, "scene")
      let window = UIWindow(windowScene: scene)
      window.rootViewController = UIHostingController(rootView: content)
      window.isHidden = false
      return window
    }

    private static func descendants(_ view: UIView) -> [UIView] { [view] + view.subviews.flatMap(descendants) }

    static func runAll() async -> Bool { await failures().isEmpty }

    static func failures() async -> [String] {
      let checks: [(String, () async throws -> Void)] = [
        ("approvedRequestStaysInReachAcrossRoots", {
          let nav = PhoneNavigation()
          let (src, desk, ctrl) = try await opened(navigation: nav)
          let subject = PhoneRoute.approval(ctrl.id)
          let approval = try await confirm(desk, .approve, subject)
          try expect(await desk.carryOut(approval.id), "approve sent")
          let approvedID = try expectSome(src.sent.last?.id, "approve id")
          guard case .done = ctrl.command.state else { throw Failure(description: "expected done") }
          try expect(src.saved.map(\.id) == [approvedID] && src.forgotten.isEmpty, "retained before OK")
          let cardAfterApprove = try expectSome(ctrl.card.state.value, "card after approve")
          try expect(desk.offers(subject).isEmpty, "withdraw off before OK")
          try expect(ApprovalPresentation.needsAckBeforeWithdraw(card: cardAfterApprove, approval: ctrl), "explains OK needed before withdraw")
          nav.path(.needsYou, desk: desk).wrappedValue = []
          try expect(desk.board.state.value?.approvals.isEmpty == true, "nothing pending")
          let menu = OutstandingMenu(desk: desk)
          try expect(menu.subjects == [subject], "unread approval in menu")
          await ctrl.command.dismiss()
          await ctrl.command.ask()
          try expect(src.forgotten == [approvedID] && src.saved.isEmpty, "forgotten only after OK")
          try expect(ctrl.canWithdraw && !ApprovalPresentation.needsAckBeforeWithdraw(card: cardAfterApprove, approval: ctrl), "withdraw offered after OK")
          let root = PhoneNavigation()
          try expect(menu.subjects == [subject], "approved request in menu even after OK")
          root.path(.board, desk: desk).wrappedValue = menu.subjects
          try expect(desk.offers(subject) == [.withdraw], "new root reaches approved request after OK")
          let withdrawal = try await confirm(desk, .withdraw, subject)
          src.cardProblem = .offline
          try expect(await desk.carryOut(withdrawal.id), "withdraw sent after OK")
          let old = try expectSome(ctrl.card.state.value, "retained card")
          try expect(old.end == .approved && !ctrl.card.state.isFresh, "refresh failed")
          try expect(ApprovalPresentation.cardChip(old, approval: ctrl) == ("Approval taken back", .neutral), "withdrawal wins")
          try expect(!ApprovalPresentation.needsAckBeforeWithdraw(card: old, approval: ctrl), "no second withdrawal")
          let withdrawID = try expectSome(src.sent.last?.id, "withdraw id")
          guard case .done = ctrl.command.state else { throw Failure(description: "withdraw done") }
          try expect(!src.forgotten.contains(withdrawID), "withdraw retained before OK")
          await ctrl.command.dismiss()
          await ctrl.command.ask()
          try expect(src.forgotten.contains(withdrawID) && CommandBannerModel.from(ctrl.command.state) == nil, "withdraw cleared on OK")

          try expect(menu.subjects.isEmpty, "acknowledged withdrawal leaves menu")
        }),

        ("approvalLeavesMenuOnlyWhenWithdrawalExpires", {
          let (src, desk, ctrl) = try await opened()
          let subject = PhoneRoute.approval(ctrl.id)
          let approval = try await confirm(desk, .approve, subject)
          try expect(await desk.carryOut(approval.id), "approve sent")
          await ctrl.command.dismiss()
          let menu = OutstandingMenu(desk: desk)
          src.cardProblem = .offline
          await ctrl.card.refresh()
          try expect(menu.subjects == [subject], "offline is no evidence that shipping began")
          src.cardProblem = .gone
          await ctrl.card.refresh()
          try expect(menu.subjects.isEmpty, "no withdrawal after the request is gone")
        }),

        ("refusalStaysUntilOK", {
          let (refSrc, desk, refCtrl) = try await opened(.refused)
          let sheet = try await confirm(desk, .reject, .approval(refCtrl.id))
          try expect(await desk.carryOut(sheet.id, "Bad migration"), "refused reject sent")
          let refusedID = try expectSome(refSrc.sent.last?.id, "refused id")
          guard case .refused = refCtrl.command.state else { throw Failure(description: "expected refused") }
          let refBanner = CommandBannerModel.from(refCtrl.command.state)
          try expect(refBanner?.tone == .danger && refBanner?.canAcknowledge == true && refSrc.forgotten.isEmpty, "refusal retained before OK")
          await refCtrl.command.dismiss()
          await refCtrl.command.ask()
          try expect(refSrc.forgotten == [refusedID] && refCtrl.command.state == .ready, "refusal forgotten on OK")
        }),

        ("cancelStillOfferedButNotForTheRunShown", {
          let src = RecordingSource()
          let desk = FactoryDesk(src)
          let item = PhoneRoute.item("item-35")
          desk.open(item)
          await desk.board.refresh()
          let sheet = try await confirm(desk, .cancel, item)
          src.replacementRun = "different-run"
          await desk.board.refresh()
          try expect(desk.offers(item).contains(.cancel), "still cancellable")
          try expect(await !desk.carryOut(sheet.id) && src.sent.isEmpty && desk.note != nil, "changed before submission")
          try expect(ConfirmationSheet.cancelWarning.contains("cannot undo"), "cancel explains published changes")
        }),

        ("startUsesLiveQueueBlocksOnOpenWorkAndClosesObsoleteSheet", {
          let openSrc = RecordingSource(.everyday)
          let open = FactoryDesk(openSrc)
          await open.board.refresh(); await open.queue.refresh()
          let holdText = try expectSome(open.startHold(of: "LIB-51")?.text, "open work hold")
          try expect(holdText.contains("LIB-42") || holdText.contains("not closed yet"), "names blocking open work")

          let src = RecordingSource(.nothingOpen)
          let desk = FactoryDesk(src)
          let board = desk.board, queue = desk.queue
          await board.refresh(); await queue.refresh()
          let baseQueue = try expectSome(queue.state.value, "queue")
          let baseAnswer = try expectSome(baseQueue.answer, "answer")
          let ticket = try expectSome(baseAnswer.tickets.first { $0.key == "LIB-51" }, "LIB-51")
          let subject = PhoneRoute.ticket(ticket.key)
          desk.open(subject)
          let sheet = try await confirm(desk, .start, subject)

          // 1. Ticket title changes in refreshed queue -> confirmation closes.
          let renamed = baseAnswer.tickets.map { t in
            t.key == "LIB-51" ? TicketQueue.Ticket(key: t.key, title: "Changed scope", url: t.url, isStarted: false, priority: t.priority, createdAt: t.createdAt, isReady: true, dependsOn: []) : t
          }
          src.queueOverride = TicketQueue(answer: .init(at: baseAnswer.at, tickets: renamed, isComplete: true), failure: nil, isAsking: false, canRefreshFrom: nil)
          await queue.refresh()
          try expect(await !desk.carryOut(sheet.id) && src.sent.isEmpty, "closes on changed ticket facts")

          // 2. Recent HTTP answer carrying a tracker failure -> start rejected.
          src.queueOverride = TicketQueue(answer: baseAnswer, failure: .init(at: Date(), reason: "rate_limited"), isAsking: false, canRefreshFrom: nil)
          await queue.refresh()
          try expect(desk.offers(subject).isEmpty, "failed tracker never offers start")

          // 3. Ticket disappears from refreshed queue -> notListed.
          src.queueOverride = TicketQueue(answer: .init(at: baseAnswer.at, tickets: baseAnswer.tickets.filter { $0.key != "LIB-51" }, isComplete: true), failure: nil, isAsking: false, canRefreshFrom: nil)
          await queue.refresh()
          try expect(desk.startHold(of: "LIB-51") == .notListed, "missing ticket is notListed")

          // 4. Restore clean queue and start LIB-51 -> done and creates open work blocking next ticket.
          src.queueOverride = nil
          await queue.refresh()
          let start = try await confirm(desk, .start, subject)
          try expect(await desk.carryOut(start.id), "start sent")
          try expect(src.sent.last?.action == .start(ticket.key, seen: ticket, revision: start.text?.revision) && start.text != nil, "exactly what was read is sent")
          try expect(board.state.value?.openWork.contains { $0.ticket == "LIB-51" } == true, "board has started LIB-51")
          try expect(desk.startHold(of: "LIB-52") != nil, "second start blocked by new open item")
        }),

        // Denied, expired, withdrawn, voided and unknown requests never appear approved.
        ("nonApprovedClosuresNeverLookApproved", {
          try expect(ApprovalPresentation.endChip(.approved) == ("Approved", .success), "approved green")
          try expect(ApprovalPresentation.endChip(.used) == ("Approved", .success), "used green")
          for nonYes: ApprovalEnd in [.denied, .expired, .withdrawn, .voided, .unknown] {
            let chip = ApprovalPresentation.endChip(nonYes)
            try expect(chip.title != "Approved" && chip.tone == .neutral, "non-yes \(nonYes) neutral")
            let pres = ApprovalPresentation.forState(standing: .closedElsewhere(nonYes), card: nil)
            try expect(pres.dockTone == .neutral && pres.dockNote == nonYes.text, "dock preserves \(nonYes) outcome")
          }
        }),

        // Debug automation is allowed exclusively for an explicitly selected StandInSource.
        ("debugAutomationAllowedOnlyForSelectedStandIn", {
          let standIn = StandInSource(.everyday, pace: quick)
          let nonStandIn = RecordingSource(.everyday)
          try expect(!PhoneLaunchOptions.allowsAutomation(for: nonStandIn, scenario: .everyday), "non-stand-in blocked even with scenario")
          try expect(!PhoneLaunchOptions.allowsAutomation(for: standIn, scenario: nil), "stand-in blocked without launch scenario")
          try expect(PhoneLaunchOptions.allowsAutomation(for: standIn, scenario: .everyday), "explicit stand-in allowed")
        }),

        ("confirmationNamesExistingPullRequestMethodChecksAndPublication", {
          let (src, desk, ctrl) = try await opened()
          let pending = try expectSome(ctrl.card.state.value, "card")
          let shaA = "9d1f0c7be24a5a3f60c8d2e1b7a4968035fce812"
          let shaB = "7be24a5a3f60c8d2e1b7a4968035fce8129d1f0c"
          let steps: [ApprovalCard.Step] = [
            .init(id: "push", action: ApprovalCard.Step.words("git_push"), target: "github-main acme/library-map:refs/heads/work/41", revision: shaA, commit: shaB, conditions: []),
            .init(id: "update", action: ApprovalCard.Step.words("update_pr"), target: "github-main acme/library-map#119", revision: shaB, commit: shaB, conditions: []),
            .init(id: "merge", action: ApprovalCard.Step.words("merge"), target: "github-main acme/library-map#119", revision: shaA, commit: shaB, conditions: [ApprovalCard.Step.words("ci_green")]),
          ]
          let would = [
            "PUBLISH THE TICKET'S CODE OR ADDRESS. Everyone who can read the repository could then read it.",
            "Do these steps, each at most once:",
            "1. Push commit \(shaB) to the branch \"work/41\" of acme/library-map.",
            "2. Update pull request #119 into \"main\".",
            "3. Merge it into \"main\" at \(shaA) (method: squash).",
            "Checks before the merge: these must pass: \"unit\", \"map\". No check may fail.",
          ]
          let card = ApprovalCard(id: ctrl.id, digest: ctrl.digest, title: pending.title, end: nil, isDecidable: true,
            critical: .notCritical, would: would.joined(separator: "\n"), isUntrusted: true, steps: steps, evidence: [], change: pending.change)
          src.cardOverride[ctrl.id] = card
          await ctrl.card.refresh()
          let sheet = try await confirm(desk, .approve, .approval(ctrl.id))
          guard case .request(_, let lines) = sheet.facts else { throw Failure(description: "request facts") }
          for line in would where !line.hasPrefix("Do these") {
            try expect(lines.contains { $0.text == line }, "missing from confirmation: \(line)")
          }
          try expect(would[4].withShortCommits == "3. Merge it into \"main\" at 9d1f0c7be24a (method: squash).", "short commit in the shown step")
          try expect(card.checks.map(\.text) == [would[5]], "the checks have their own place")
          try expect(card.warnings.contains { $0.text.contains("PUBLISH THE TICKET'S CODE OR ADDRESS") }, "disclosure warning included on confirmation")
          try expect(ApprovalPresentation.withdrawConsequence.contains("asks again") && ApprovalPresentation.withdrawConsequence.contains("only you can approve"), "withdraw explains replacement request")
        }),

        ("lateQuestionCannotReplaceRejection", {
          let (src, desk, ctrl) = try await opened(.code)
          let subject = PhoneRoute.approval(ctrl.id)
          src.holdQuestion = true
          desk.confirm(.command(.approve), about: subject)
          try await waitUntil("held question") { src.question != nil }
          let rejection = try await confirm(desk, .reject, subject)
          src.question?.resume()
          try await waitUntil("answer") { src.answered == 1 }
          try expect(desk.confirmation == rejection && src.sent.isEmpty, "rejection stays open")
          try expect(!rejection.isComplete(" ") && rejection.isComplete("No"), "reason required")
        }),

        ("reopeningWaitsForPreviousQuestion", {
          let nav = PhoneNavigation()
          let (src, desk, ctrl) = try await opened(navigation: nav)
          let subject = PhoneRoute.approval(ctrl.id)
          src.holdQuestion = true
          desk.confirm(.command(.approve), about: subject)
          try await waitUntil("held question") { src.question != nil }
          let path = nav.path(.needsYou, desk: desk)
          path.wrappedValue = []
          try expect(desk.confirmation == nil && desk.approval(ctrl.id) == nil, "leaving invalidates question")
          path.wrappedValue = [subject]
          await desk.approval(ctrl.id)?.card.refresh()
          desk.confirm(.command(.approve), about: subject)
          await Task.yield()
          src.question?.resume()
          try await waitUntil("new question") { src.answered == 2 && desk.confirmation?.readiness == .ready(needsCode: false) }
          try expect(!src.overlap && src.sent.isEmpty, "questions must be serialized")
        }),

        ("failedRetryCannotUsePreviousQuestion", {
          let (src, desk, ctrl) = try await opened()
          let subject = PhoneRoute.approval(ctrl.id)
          let first = try await confirm(desk, .approve, subject)
          try expect(first.isComplete(""), "first approval ready")
          desk.goBack()
          src.questionProblem = .offline
          let retry = try await confirm(desk, .approve, subject)
          try expect(retry.readiness == .failed(.offline) && !retry.isComplete("123456"), "retry failed")
          try expect(await !desk.carryOut(retry.id) && src.sent.isEmpty, "no old challenge")
        }),

        ("secureCodeAndUnreadableChange", {
          let (src, desk, ctrl) = try await opened(.code)
          let sheet = try await confirm(desk, .approve, .approval(ctrl.id))
          try expect(!sheet.isComplete("   ") && sheet.isComplete("123456"), "code required")
          // Why: a digit too many was sent, and the refusal looked like a wrong code.
          try expect(ConfirmationSheet.code("1234567") == "123456" && ConfirmationSheet.code("123 456") == "123456", "six digits at most")
          let window = try mount(ConfirmationSheet(desk: desk, id: sheet.id))
          defer { window.isHidden = true }
          try await waitUntil("secure one-time field") {
            descendants(window).compactMap { $0 as? UITextField }.contains { $0.isSecureTextEntry && $0.textContentType == .oneTimeCode }
          }
          src.cardOverride[ctrl.id] = ApprovalCard(id: ctrl.id, digest: ctrl.digest, title: ctrl.outsideTitle?.text ?? "",
            end: nil, isDecidable: true, critical: .notCritical, would: "", isUntrusted: false, steps: [], evidence: [], change: .unreadable)
          await ctrl.card.refresh()
          try expect(ctrl.standing == .open && !ctrl.canApprove, "standing open while approve off")
          try expect(await !desk.carryOut(sheet.id, "123456") && desk.note != nil && src.sent.isEmpty, "unreadable change closes confirmation")
        }),

        // Why: the button worked as soon as the end was in view, also when nobody had seen the warnings above it.
        ("approvalWaitsUntilEveryPartWasOnTheScreen", {
          let (src, desk, ctrl) = try await opened()
          let subject = PhoneRoute.approval(ctrl.id)
          let pending = try expectSome(ctrl.card.state.value, "card")
          @MainActor func ask(_ warnings: Int, steps: Int, _ size: DynamicTypeSize) async throws -> (Confirmation.ID, UIWindow) {
            let would = (0..<warnings).map { "Something nobody has called harmless, number \($0)." }
            src.cardOverride[ctrl.id] = ApprovalCard(id: ctrl.id, digest: ctrl.digest, title: pending.title, end: nil,
              isDecidable: true, critical: .notCritical, would: would.joined(separator: "\n"), isUntrusted: false,
              steps: Array(pending.steps.prefix(steps)), evidence: [], change: pending.change)
            await ctrl.card.refresh()
            let id = try await confirm(desk, .approve, subject, reading: false).id
            return (id, try mount(ConfirmationSheet(desk: desk, id: id).dynamicTypeSize(size)))
          }
          let (short, shortWindow) = try await ask(1, steps: 1, .large)
          try await waitUntil("a short request is read at once") { desk.confirmation?.isRead == true }
          shortWindow.isHidden = true
          try expect(desk.confirmation?.id == short, "the same confirmation")
          desk.goBack()

          let (long, window) = try await ask(40, steps: 3, .accessibility3)
          defer { window.isHidden = true }
          @MainActor func page() -> UIScrollView? {
            descendants(window).compactMap { $0 as? UIScrollView }.filter { $0.contentSize.height > 2_000 }.max { $0.bounds.height < $1.bounds.height }
          }
          try await waitUntil("long page") { page() != nil }
          let scroll = try expectSome(page(), "page")
          @MainActor func go(to y: CGFloat) async throws {
            scroll.setContentOffset(CGPoint(x: 0, y: y), animated: false)
            try await Task.sleep(for: .milliseconds(60))
          }
          let inset = scroll.adjustedContentInset
          let top = -inset.top, end = scroll.contentSize.height + inset.bottom - scroll.bounds.height
          let sight = scroll.bounds.height - inset.top - inset.bottom
          try await go(to: end)
          try expect(desk.confirmation?.isRead == false, "a jump to the end reads nothing between")
          try expect(await !desk.carryOut(long) && src.sent.isEmpty && desk.confirmation?.id == long, "nothing goes out unread")
          // What the bar at the bottom covers is not in sight.
          for y in stride(from: top, to: end, by: sight + inset.bottom / 2) { try await go(to: y) }
          try expect(desk.confirmation?.isRead == false, "the bar covers a part of each page")
          for y in stride(from: top, to: end, by: sight - 20) { try await go(to: y) }
          try await go(to: end)
          try await waitUntil("read page by page") { desk.confirmation?.isRead == true }
          try expect(await desk.carryOut(long) && src.sent.count == 1, "then it goes out")
        }),

        // Why: the last line of a ticket is as much an order to the agents as its title.
        ("startWaitsUntilTheWholeTicketWasOnTheScreen", {
          let src = RecordingSource(.nothingOpen)
          let desk = FactoryDesk(src)
          await desk.board.refresh(); await desk.queue.refresh()
          let subject = PhoneRoute.ticket("LIB-51")
          desk.open(subject)
          for count in [1, 200] {
            let lines = (0..<count).map { "Line \($0) of the ticket." }.joined(separator: "\n")
            src.textOverride = TicketText(title: "Made up", description: lines, comments: [], revision: "\(count)")
            let sheet = try await confirm(desk, .start, subject, reading: false)
            let window = try mount(ConfirmationSheet(desk: desk, id: sheet.id))
            defer { window.isHidden = true }
            if count == 1 {
              try await waitUntil("a short ticket is read at once") { desk.confirmation?.isRead == true }
            } else {
              try await waitUntil("long page") {
                descendants(window).compactMap { $0 as? UIScrollView }.contains { $0.contentSize.height > 2_000 }
              }
              try await Task.sleep(for: .milliseconds(200))
              try expect(await !desk.carryOut(sheet.id) && src.sent.isEmpty && desk.confirmation?.isRead == false, "nothing starts unread")
            }
          }
        }),

        ("closingConfirmationKeepsTheTheme", {
          let (_, desk, ctrl) = try await opened()
          let sheet = try await confirm(desk, .reject, .approval(ctrl.id))
          desk.goBack()
          for theme in [FactoryTheme.solarizedDark, .paper] {
            let closing = ConfirmationSheet(desk: desk, id: sheet.id).factoryTheme(theme)
            let color = try await picture(theme.background, "theme color")
            try expect(try await picture(closing, "closing confirmation") == color, "a closing confirmation stays on the theme")
          }
        }),

        ("poppedPageKeepsDrawingUntilItDisappears", {
          let desk = FactoryDesk(RecordingSource())
          await desk.board.refresh()
          let route = PhoneRoute.item("item-35")
          desk.open(route)
          let window = try mount(PhoneDestination(route: route, desk: desk).environment(desk))
          defer { window.isHidden = true }
          try await waitUntil("item scroll view") { descendants(window).contains { $0 is UIScrollView } }
          // Keep the destination mounted as NavigationStack does during the transition.
          desk.close(route)
          await desk.board.refresh()
          window.layoutIfNeeded()
          try expect(desk.command(route) == nil && descendants(window).contains { $0 is UIScrollView },
            "closing the desk page must not blank the departing screen")
        }),

        ("unsentResultSurvivesNavigation", {
          let src = RecordingSource()
          let desk = FactoryDesk(src)
          let path = PhoneNavigation().path(.needsYou, desk: desk)
          let subject = PhoneRoute.item("item-35")
          await desk.board.refresh()
          path.wrappedValue = [subject]
          let sheet = try await confirm(desk, .cancel, subject)
          src.holdSend = true
          let sending = Task { await desk.carryOut(sheet.id) }
          try await waitUntil("sending") { src.sending != nil }
          path.wrappedValue = []
          src.sending?.resume(returning: .refused(.notSent(.loginUnavailable)))
          _ = await sending.value
          let menu = OutstandingMenu(desk: desk)
          try expect(src.saved.isEmpty && menu.subjects == [subject], "unsaved result stays reachable")
          path.wrappedValue = menu.subjects
          let command = try expectSome(desk.command(subject), "outstanding command")
          guard case .refused(_, .notSent(.loginUnavailable)) = command.state else { throw Failure(description: "missing refusal") }
          await command.dismiss()
          try expect(menu.subjects.isEmpty, "only OK removes failure")
        }),

        ("restoredRefusalScrollsAboveItsActionAtLargestSize", {
          let src = RecordingSource()
          let previous = FactoryCommand(.cancel("item-35", seen: nil, reason: nil))
          src.saved = [previous]
          src.outcomes[previous.id] = .refused(.earlierUnsettled)
          let desk = FactoryDesk(src)
          desk.open(previous.action.subject)
          let command = try expectSome(desk.command(previous.action.subject), "restored command")
          await command.ask()
          let banner = try expectSome(CommandBannerModel.from(command.state), "refusal")
          try expect(banner.canAcknowledge && banner.message.contains(Refusal.earlierUnsettled.text), "refusal with OK")
          let window = try mount(Color.clear.safeAreaInset(edge: .bottom) { CommandDock(controller: command) }
            .environment(desk).dynamicTypeSize(.accessibility5).frame(width: 640, height: 180))
          defer { window.isHidden = true }
          try await waitUntil("scrollable refusal") {
            descendants(window).compactMap { $0 as? UIScrollView }.contains { $0.bounds.height > 0 && $0.contentSize.height > $0.bounds.height }
          }
          await command.dismiss()
          try await waitUntil("acknowledged refusal") { src.saved.isEmpty }
          // An OK that couldn't put it away says so, and an acceptance keeps what the last question told.
          let stuck = CommandBannerModel.from(.done(previous), isStuck: true)
          try expect(stuck?.canAcknowledge == true && stuck?.message.contains(CommandController.stuckText) == true, "OK can be tried again")
          let accepted = CommandBannerModel.from(.accepted(previous, unresolved: .notAsked(.offline)))
          try expect(accepted?.canAsk == true && accepted?.isBusy == false && accepted?.message.contains(SourceProblem.offline.text) == true, "failed check is shown")
        }),

        // Stale review shows staleNote and withholds green "No objection" verdict.
        ("staleReviewShowsStaleNoteAndWithholdsGreenVerdict", {
          let now = Date()
          let detail = try await StandInSource(.everyday, pace: quick).detail(of: "item-42")
          let fresh = ReviewVerdictBadge.make(verdict: .known(.approve), detailState: .fresh(detail, readAt: now))
          try expect(fresh.tone == .success && fresh.text == "No objection" && fresh.staleNote == nil, "fresh approve green")
          let staleState = ScreenState<ItemDetail>.stale(detail, readAt: now.addingTimeInterval(-300), problem: .offline)
          let stale = ReviewVerdictBadge.make(verdict: .known(.approve), detailState: staleState)
          try expect(stale.tone == .neutral && stale.text == "Last known: No objection" && stale.staleNote == staleState.staleNote, "stale withholds green and carries staleNote")
        }),

        ("noInternalCodesAndResumeCancelVerifyResultingBoardItems", {
          let failure = TicketQueue.Failure(at: Date(), reason: "rate_limited")
          try expect(failure.text != "rate_limited" && !failure.text.contains("rate_limited"), "tracker failure translated")
          try expect(!Refusal.other(code: "no_stopped_run").text.contains("no_stopped_run"), "no_stopped_run translated")
          let request = FactoryCommand(.cancel("item-35", seen: nil, reason: nil))
          let refusal = CommandBannerModel.from(.refused(request, .other(code: "custom_internal_code")))
          let text = try expectSome(refusal?.message, "refusal message")
          try expect(!text.contains("custom_internal_code") && text.contains("The factory refused it"), "unknown refusal has no code")
          let unknownVerdict = ReviewVerdictBadge.make(verdict: .other("needs_changes"), detailState: .loading)
          try expect(!unknownVerdict.text.contains("needs_changes") && unknownVerdict.tone == .attention, "unknown verdict hides raw code")

          let src = RecordingSource()
          let desk = FactoryDesk(src)
          let board = desk.board
          await board.refresh()
          let cancelled = try expectSome(board.state.value?.item("item-29"), "cancelled item")
          let status = cancelled.status(in: board.state)
          try expect(cancelled.record.facts.endReason == "owner_cancelled" && !status.now.contains("owner_cancelled"), "no cancellation code")
          desk.open(.item("item-35"))
          let resume = try await confirm(desk, .resume, .item("item-35"))
          try expect(await desk.carryOut(resume.id), "resume sent")
          let resumed = try expectSome(board.state.value?.item("item-35"), "resumed item-35")
          try expect(resumed.status.attention == .working && !resumed.status.offers.contains(.resume), "item-35 now working")

          desk.open(.item("item-38"))
          let cancel = try await confirm(desk, .cancel, .item("item-38"))
          try expect(await desk.carryOut(cancel.id, "Superseded"), "cancel sent")
          let stopping = try expectSome(board.state.value?.item("item-38"), "stopping item-38")
          try expect(stopping.status.offers.isEmpty && (stopping.record.facts.state == .known(.stopping) || stopping.status.attention == .cancelled), "item-38 stopping with no offers")
          try await waitUntil("item-38 cancelled") {
            await board.refresh()
            return board.state.value?.item("item-38")?.status.attention == .cancelled
          }
        }),

        // Accessibility sizes remove 3-line item title clamp; queue stays idle on Needs You tab and runs on Board tab.
        ("accessibilityUnclampsTitlesAndHiddenBoardQueueStaysIdle", {
          try expect(NeedsYouSummary.titleLineLimit(for: .large) == 3, "standard text clamps at 3 lines")
          try expect(NeedsYouSummary.titleLineLimit(for: .accessibility1) == nil && NeedsYouSummary.titleLineLimit(for: .accessibility5) == nil, "accessibility sizes unclamped")

          let src = RecordingSource()
          let nav = PhoneNavigation()
          let root = PhoneRootView(desk: FactoryDesk(src), appearance: FactoryAppearance(), navigation: nav)
          // A window outside the app's own scene counts as in the background unless told otherwise.
          let scene = Scene()
          let window = try mount(TestScene(scene: scene, root: root))
          defer { window.isHidden = true }
          try await waitUntil("initial board") { src.boardCalls >= 1 && src.subscriberCount >= 2 }
          src.emitChange()
          try await waitUntil("second board") { src.boardCalls >= 2 }
          try expect(src.queueCalls == 0, "queue never polled while Needs you tab is active")

          nav.selectedTab = .board
          try await waitUntil("initial queue") { src.queueCalls >= 1 && src.subscriberCount == 3 }
          nav.selectedTab = .needsYou
          try await waitUntil("queue unsubscribed") { src.subscriberCount == 2 }
          let countAfterLeavingBoard = src.queueCalls
          src.emitChange()
          try await waitUntil("third board") { src.boardCalls >= 3 }
          try expect(src.queueCalls == countAfterLeavingBoard, "queue stops polling after leaving Board tab")
          scene.phase = .background
          try await waitUntil("background unsubscribed") { src.subscriberCount == 0 }
          let reads = src.boardCalls
          src.emitChange()
          scene.phase = .active
          try await waitUntil("resumed") { src.subscriberCount == 2 && src.boardCalls > reads }
          try expect(src.boardCalls == reads + 1, "only the foreground read")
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

          let (lostSrc, desk, lostCtrl) = try await opened()
          let subject = PhoneRoute.approval(lostCtrl.id)
          let reject = try await confirm(desk, .reject, subject)
          lostSrc.loseAnswer = true
          _ = await desk.carryOut(reject.id, "Not ready")
          let banner = CommandBannerModel.from(lostCtrl.command.state)
          try expect(banner?.canAsk == true && banner?.canStopAsking == true && banner?.canAcknowledge == false, "ask + stop asking")
          lostSrc.canForget = false
          desk.confirm(.giveUp, about: subject)
          let stop = try expectSome(desk.confirmation, "stop confirmation")
          try expect(await !desk.carryOut(stop.id) && lostCtrl.standing == .unsettled, "failed forget keeps unsettled")
          let lost = try expectSome(lostSrc.sent.first, "sent rejection")
          lostSrc.outcomes[lost.id] = .done
          await lostCtrl.command.ask()
          try expect(lostCtrl.standing == .decided && lostSrc.sent.count == 1, "released receipt without resending")

          let (lockedSrc, _, lockedCtrl) = try await opened()
          lockedSrc.unsettledProblem = .loginUnavailable
          await lockedCtrl.command.ask()
          try expect(lockedCtrl.standing == .failed(.loginUnavailable) && !lockedCtrl.canApprove && !lockedCtrl.canReject, "unsettled error locks decisions")

          let huge = StandInSource(.hugeChange, pace: quick)
          guard case .shown(let big) = try await huge.approval(huge.board().approvals[0].id).change else { throw Failure(description: "huge") }
          try expect(big.isComplete && big.fileCount == 41 && !big.bytes.isEmpty, "whole huge diff")
        }),
      ]

      // Each line goes out at once. `print` holds lines back, so a crash also took the results before it.
      func say(_ line: String) { FileHandle.standardOutput.write(Data("\(line)\n".utf8)) }
      var failed: [String] = []
      for (name, run) in checks {
        say("RUN \(name)")
        do { try await run(); say("PASS \(name)") }
        catch { let msg = "\(name): \(error)"; say("FAIL \(msg)"); failed.append(msg) }
      }
      say("PhoneBehaviorTests: \(checks.count - failed.count)/\(checks.count) passed")
      return failed
    }
  }
#endif
