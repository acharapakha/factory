import FactoryDiff
import FactoryModel
import FactoryTheme
import SwiftUI

struct ApprovalPresentation: Equatable {
  let dockNote: String
  let dockTone: FactoryTone
  let irreversibleWarning: String

  static func endChip(_ end: ApprovalEnd) -> (title: String, tone: FactoryTone) {
    switch end {
    case .approved, .used: ("Approved", .success)
    case .denied: ("Rejected", .neutral)
    case .expired: ("Expired", .neutral)
    case .withdrawn: ("Approval taken back", .neutral)
    case .voided, .unknown: ("Closed", .neutral)
    }
  }

  static func cardChip(_ card: ApprovalCard, approval: ApprovalController) -> (title: String, tone: FactoryTone) {
    if let end = approval.end { return endChip(end) }
    let pendingTone: FactoryTone = card.critical.isCriticalOrUnknown ? .danger : .attention
    return (card.critical.chipTitle ?? "Waiting for decision", pendingTone)
  }

  static func forState(
    standing: ApprovalController.Standing, card: ApprovalCard?, commandState: CommandState = .ready, canWithdraw: Bool = false
  ) -> ApprovalPresentation {
    let warning: String = if let card {
      switch card.critical {
      case .critical(let hits): "Critical change. Pushing and merging cannot be undone automatically. \(hits.map(\.reason).joined(separator: " "))"
      case .unknown: "Nobody could check whether this change is critical. Treat pushing and merging as irreversible."
      case .notCritical: "Approving runs the listed steps on this exact commit. Rejecting ends the work on this ticket and cannot be undone."
      }
    } else { "Read the card and change before deciding." }

    let (note, tone): (String, FactoryTone) = switch standing {
    case .loading: ("Reading request…", .neutral)
    case .failed: ("Could not read request.", .danger)
    case .changed: ("Request changed. This version cannot be decided.", .danger)
    case .closedElsewhere(let end):
      if canWithdraw { ("Approved. Can still be taken back before shipping begins.", .attention) }
      else { (end.text, (end == .approved || end == .used) ? .success : .neutral) }
    case .unsettled: ("Outcome unknown. See notice above.", .attention)
    case .decided:
      if case .done(let cmd) = commandState, cmd.action.kind == .approve {
        ("Decision recorded. Tap OK above to continue.", .success)
      } else {
        ("Decision recorded. Tap OK above to continue.", .neutral)
      }
    case .notNow(.stale): ("Old answer. Check now before deciding.", .attention)
    case .notNow(.notDecidable): ("Factory takes no decision on this now.", .neutral)
    case .notNow(.notFromHere): ("Decisions are not offered from here.", .neutral)
    case .open:
      if let card, case .shown = card.change {
        card.critical.isCriticalOrUnknown ? ("Critical change. Cannot be undone once merged.", .danger) : ("Read the card, review and change before deciding.", .attention)
      } else { ("Change cannot be read — approve is off.", .danger) }
    }
    return ApprovalPresentation(dockNote: note, dockTone: tone, irreversibleWarning: warning)
  }

  static func evidenceLabel(_ raw: String) -> String {
    if raw.hasPrefix("diff:") { return "Change" + raw.dropFirst(4) }
    if raw.hasPrefix("check_result:") { return "Check result" + raw.dropFirst(12) }
    if raw.hasPrefix("critical_mark:") { return "Critical check" + raw.dropFirst(13) }
    return raw.replacingOccurrences(of: "_", with: " ")
  }

  static let withdrawConsequence =
    "Takes back your approval of this exact request as long as no push or merge step has started. Nothing is pushed or merged under it. The factory asks again, and only you can approve the new request."
  static let rejectConsequence =
    "Rejecting refuses this request and ends remaining work on the item for good."

  static func needsAckBeforeWithdraw(card: ApprovalCard, approval: ApprovalController) -> Bool {
    approval.end == .approved && !approval.canWithdraw && card.isWithdrawable && card.digest == approval.digest
      && approval.card.state.isFresh && approval.command.offers(.withdraw)
      && approval.command.problem == nil && !approval.command.state.isUnsettled && approval.command.state != .ready
  }
}

struct StepRow: Equatable {
  let number: Int, action: String, repository: String?, destination: String, targetRevision: String?, commit: String?, conditions: [String]
}

enum StepPresentation {
  static func shortRevision(_ raw: String) -> String {
    raw.count >= 40 && raw.allSatisfy(\.isHexDigit) ? String(raw.prefix(12)) : raw
  }

  private static func parseTarget(_ target: String) -> (repo: String?, dest: String?, base: String?) {
    if target.hasPrefix("git ") { return (nil, "branch \(target.dropFirst(4))", nil) }
    if target.hasPrefix("code host ") { let r = String(target.dropFirst(10)); return (r.contains("/") ? r : nil, nil, nil) }
    let parts = target.split(separator: " ", maxSplits: 1)
    let object = parts.count == 2 ? String(parts[1]) : target
    if let range = object.range(of: ":refs/heads/") { return (String(object[..<range.lowerBound]), "branch \(object[range.upperBound...])", nil) }
    if let colon = object.firstIndex(of: ":") {
      let repo = String(object[..<colon]), spec = String(object[object.index(after: colon)...])
      if let arrow = spec.range(of: "->") {
        let head = String(spec[..<arrow.lowerBound]), base = String(spec[arrow.upperBound...])
        return (repo, "\(head) → \(base)", base)
      }
      return (repo, spec, nil)
    }
    if let hash = object.firstIndex(of: "#") { return (String(object[..<hash]), "pull request #\(object[object.index(after: hash)...])", nil) }
    return (object.contains("/") ? object : nil, target, nil)
  }

  private static func baseFromLines(_ lines: [ApprovalCard.Line]) -> String? {
    for line in lines {
      if let r = line.text.range(of: "into \""), let end = line.text[r.upperBound...].firstIndex(of: "\"") {
        return String(line.text[r.upperBound..<end])
      }
    }
    return nil
  }

  static func rows(for steps: [ApprovalCard.Step], lines: [ApprovalCard.Line] = []) -> [StepRow] {
    let parsed = steps.map { parseTarget($0.target) }
    let sharedRepo = parsed.compactMap(\.repo).first
    let knownBase = parsed.compactMap(\.base).first ?? baseFromLines(lines)
    return zip(steps.enumerated(), parsed).map { pair, p in
      let (idx, step) = pair
      let action = step.action.prefix(1).uppercased() + step.action.dropFirst()
      let repo = p.repo ?? sharedRepo
      let dest = if let d = p.dest { (d.hasPrefix("pull request #") && knownBase != nil) ? "\(d) → \(knownBase!)" : d }
        else { knownBase.map { "branch \($0)" } ?? (repo ?? step.target) }
      return StepRow(number: idx + 1, action: action, repository: repo, destination: dest,
        targetRevision: step.revision.map(shortRevision), commit: step.commit.map(shortRevision), conditions: step.conditions)
    }
  }
}

struct ApprovalScreen: View {
  @Environment(\.factoryTheme) private var theme
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  @Environment(\.scenePhase) private var phase
  @Environment(\.dismiss) private var dismiss

  let approval: ApprovalController
  let desk: FactoryDesk
  private var board: ScreenController<Board> { desk.board }
  private var subject: PhoneRoute { .approval(approval.id) }
  @State private var detail: ScreenController<ItemDetail>?
  @State private var atDecision = false

  init(approval: ApprovalController, desk: FactoryDesk) {
    self.approval = approval; self.desk = desk
    _detail = State(initialValue: approval.listed?.item.map { .detail(of: $0, desk.source) })
  }

  var body: some View {
    let presentation = ApprovalPresentation.forState(
      standing: approval.standing, card: approval.card.state.value, commandState: approval.command.state, canWithdraw: approval.canWithdraw)
    ScrollViewReader { proxy in
      PhoneScroll {
        StaleBanner(state: approval.card.state, isAsking: approval.card.isAsking) { await approval.card.refresh() }
        if approval.card.state.isFresh { StaleBanner(state: board.state, isAsking: board.isAsking) { await board.refresh() } }
        CommandStatusBanner(controller: approval.command)
        standingBanner
        cardBody(presentation: presentation)
      }
      .refreshable { async let b: Void = board.refresh(); async let c: Void = approval.card.refresh(); async let d: Void = detail?.refresh() ?? (); _ = await (b, c, d) }
      .safeAreaInset(edge: .bottom, spacing: 0) { dock(presentation, proxy: proxy) }
    }
    .navigationTitle("Decision").navigationBarTitleDisplayMode(.inline).toolbarVisibility(.hidden, for: .tabBar)
    .task(id: phase == .background) {
      guard phase != .background else { return }
      async let a: Void = approval.run(); async let d: Void = detail?.run() ?? (); _ = await (a, d)
    }
  }

  @ViewBuilder
  private func cardBody(presentation: ApprovalPresentation) -> some View {
    switch approval.card.state {
    case .loading: LoadingCard("Reading approval card…")
    case .failed(.gone) where approval.standing == .unsettled:
      FactoryCard(tone: .attention) {
        Text(verbatim: approval.title).factoryFont(.h3).foregroundStyle(theme.heading)
        Text("This request is no longer open while the app checks what became of your decision. Do not decide again until the outcome is known.")
          .factoryFont(.body).foregroundStyle(theme.text).fixedSize(horizontal: false, vertical: true)
      }
      digestFooter(approval.digest)
    case .failed(.gone) where approval.standing == .decided:
      let isApproved: Bool = if case .done(let cmd) = approval.command.state { cmd.action.kind == .approve } else { false }
      FactoryCard(tone: isApproved ? .success : nil) {
        Text(verbatim: approval.title).factoryFont(.h3).foregroundStyle(theme.heading)
        Text("Your decision was recorded and this request is closed.").factoryFont(.body).foregroundStyle(theme.text)
      }
      digestFooter(approval.digest)
    case .failed(let problem):
      FactoryEmptyState(title: "Could not read request", message: problem.text, tone: .danger) {
        Button("Try again") { Task { await approval.card.refresh() } }.buttonStyle(PhoneButtonStyle(.primary))
      }
    case .fresh(let card, _), .stale(let card, _, _):
      cardContent(card, presentation: presentation)
    }
  }

  @ViewBuilder
  private var standingBanner: some View {
    switch approval.standing {
    case .changed:
      FactoryBanner(tone: .danger, title: "This request changed while it was open", message: "Nothing was decided. Go back and open the new request.")
    case .closedElsewhere(let end) where !approval.canWithdraw:
      let isYes = end == .approved || end == .used
      FactoryBanner(tone: isYes ? .success : .neutral, title: isYes ? "Approved" : "Request closed", message: end.text)
    case .notNow(.notDecidable):
      FactoryBanner(tone: .neutral, title: "Not decidable right now", message: "The factory takes no decision on this request now.")
    case .notNow(.notFromHere):
      FactoryBanner(tone: .neutral, title: "Read-only from here", message: "This factory does not offer decisions to this app. Decide in the terminal.")
    default: EmptyView()
    }
  }

  @ViewBuilder
  private func cardContent(_ card: ApprovalCard, presentation: ApprovalPresentation) -> some View {
    let chip = ApprovalPresentation.cardChip(card, approval: approval)
    FactoryStateChip(chip.title, tone: chip.tone)
    Text(verbatim: card.title).factoryFont(.h2).foregroundStyle(theme.heading).fixedSize(horizontal: false, vertical: true)
    if let summary = approval.listed {
      Text("Asked at \(Clock.short(summary.askedAt))").factoryFont(.detail).foregroundStyle(theme.textSecondary)
    }
    if desk.offers(subject).contains(.withdraw) {
      withdrawPrompt
    } else if !card.isPending, ApprovalPresentation.needsAckBeforeWithdraw(card: card, approval: approval) {
      FactoryBanner(
        tone: .attention, title: "Approval can still be taken back",
        message: "Tap OK above to acknowledge the previous result before taking back this approval.")
    }
    if let itemID = approval.listed?.item {
      NavigationLink(value: PhoneRoute.item(itemID)) { Label("Open work item", systemImage: "doc.text") }.buttonStyle(PhoneButtonStyle(.secondary))
    }

    SectionHeading(title: "What approving would do")
    switch card.critical {
    case .critical(let hits):
      FactoryCard(tone: .danger) {
        Text("Critical change").factoryFont(.h4).foregroundStyle(theme.text(.danger))
        ForEach(Array(hits.enumerated()), id: \.offset) { _, hit in
          Text(verbatim: hit.reason).factoryFont(.bodyStrong).foregroundStyle(theme.heading)
          ForEach(hit.subjects, id: \.self) { subject in
            Text(verbatim: subject).factoryFont(.codeSmall).foregroundStyle(theme.textSecondary)
          }
          if hit.subjectCount > hit.subjects.count {
            Text("and \(hit.subjectCount - hit.subjects.count) more").factoryFont(.detail).foregroundStyle(theme.textSecondary)
          }
        }
      }
    case .unknown:
      FactoryBanner(tone: .danger, title: "Criticality unknown", message: "Nobody could verify whether this change hits a critical rule. Treat it as critical.")
    case .notCritical: EmptyView()
    }

    FactoryCard {
      if card.isUntrusted {
        Text("Parts of this come from the ticket and the agent. They stand in quotes.").factoryFont(.caption).foregroundStyle(theme.textSecondary)
      }
      ForEach(Array(card.lines.enumerated()), id: \.offset) { _, line in
        Text(verbatim: line.text).factoryFont(line.isWarning ? .detailStrong : .detail)
          .foregroundStyle(line.isWarning ? theme.text(.attention) : theme.text).fixedSize(horizontal: false, vertical: true)
      }
    }

    if !card.steps.isEmpty {
      SectionHeading(title: "Steps")
      stepsCard(StepPresentation.rows(for: card.steps, lines: card.lines))
    }

    if !card.evidence.isEmpty {
      SectionHeading(title: "Checks and evidence")
      FactoryCard {
        ForEach(card.evidence, id: \.name) { item in
          FactoryKeyValueRow(ApprovalPresentation.evidenceLabel(item.name), value: String(item.digest.rawValue.prefix(19)), monospacedValue: true)
        }
      }
    }

    if let detail {
      let shownChange: Change? = if case .shown(let c) = card.change { c } else { nil }
      ReviewSection(detail: detail, expectedChange: shownChange)
    }

    SectionHeading(title: "The change")
    switch card.change {
    case .none: Text("No single file change is attached to this request.").factoryFont(.detail).foregroundStyle(theme.textSecondary)
    case .unreadable:
      FactoryBanner(tone: .danger, title: "The change could not be read", message: "Approve is unavailable because the stored change cannot be read. You can still reject it.")
    case .differs:
      FactoryBanner(tone: .danger, title: "Change does not match this request", message: "What the factory sent differs from the request digest. Nothing is shown and it cannot be approved.")
    case .shown(let change):
      Text("Commit \(change.commit.prefix(12))").factoryFont(.codeSmall)
      DiffView(bytes: change.bytes).frame(height: 520)
    }

    decisionSection(card, presentation: presentation).id("decide").onScrollVisibilityChange(threshold: 0.05) { atDecision = $0 }

    digestFooter(card.digest).id("digest")
  }

  private func stepsCard(_ rows: [StepRow]) -> some View {
    let repos = Set(rows.compactMap(\.repository))
    let singleRepo = repos.count == 1 ? repos.first : nil
    return FactoryCard {
      if let singleRepo {
        FactoryKeyValueRow("Repository", value: singleRepo, monospacedValue: true)
      }
      ForEach(rows, id: \.number) { row in
        VStack(alignment: .leading, spacing: FactorySpacing.xs) {
          Text(verbatim: "\(row.number). \(row.action)").factoryFont(.bodyStrong).foregroundStyle(theme.heading)
          if singleRepo == nil, let repo = row.repository {
            Text(verbatim: "Repository: \(repo)").factoryFont(.codeSmall).foregroundStyle(theme.textSecondary)
          }
          Text(verbatim: "Destination: \(row.destination)").factoryFont(.codeSmall).foregroundStyle(theme.textSecondary)
          if let rev = row.targetRevision {
            Text(verbatim: "Target revision: \(rev)").factoryFont(.codeSmall).foregroundStyle(theme.textSecondary)
          }
          if let commit = row.commit {
            Text(verbatim: "Commit: \(commit)").factoryFont(.codeSmall).foregroundStyle(theme.textSecondary)
          }
          if !row.conditions.isEmpty {
            Text(verbatim: "Only when \(row.conditions.joined(separator: ", "))").factoryFont(.detail).foregroundStyle(theme.text(.attention))
          }
        }
      }
    }
  }

  private func digestFooter(_ digest: Digest) -> some View {
    FactoryCard {
      FactoryKeyValueRow("Request digest", value: digest.rawValue, monospacedValue: true)
    }
  }

  @ViewBuilder
  private var withdrawPrompt: some View {
    VStack(alignment: .leading, spacing: FactorySpacing.sm) {
      FactoryBanner(
        tone: .attention, title: "Approval can still be taken back",
        message: ApprovalPresentation.withdrawConsequence)
      Button("Take back approval…") {
        desk.confirm(.command(.withdraw), about: subject)
      }.buttonStyle(PhoneButtonStyle(.danger))
    }
  }

  @ViewBuilder
  private func decisionSection(_ card: ApprovalCard, presentation: ApprovalPresentation) -> some View {
    let offers = desk.offers(subject)
    if approval.standing == .open || approval.standing == .notNow(.stale) {
      SectionHeading(title: "Your decision")
    }
    if approval.standing == .open {
      FactoryBanner(tone: card.critical.isCriticalOrUnknown ? .danger : .attention, title: "Before you decide", message: presentation.irreversibleWarning)
    }
    if offers.contains(.approve) {
      Button("Approve…") { desk.confirm(.command(.approve), about: subject) }.buttonStyle(PhoneButtonStyle(.primary))
    } else if approval.standing == .open {
      if approval.command.state != .ready {
        Text("Dismiss the notice above with OK before deciding again.")
          .factoryFont(.detail).foregroundStyle(theme.textSecondary)
      } else if case .shown = card.change {
        EmptyView()
      } else {
        Text("Don't approve what you can't read. Approve is unavailable until the change can be shown.")
          .factoryFont(.detail).foregroundStyle(theme.text(.danger))
      }
    }
    if offers.contains(.reject) {
      Button("Reject and end item…") { desk.confirm(.command(.reject), about: subject) }.buttonStyle(PhoneButtonStyle(.danger))
    }
    if approval.standing == .open {
      Button("Leave for now") { dismiss() }.buttonStyle(PhoneButtonStyle(.secondary))
      Text("Leaving keeps this request open. Nothing ships and nothing ends.").factoryFont(.caption).foregroundStyle(theme.textSecondary)
    } else if approval.standing == .notNow(.stale) {
      Text("Whether this still waits is unknown on old data. Check now above before deciding.")
        .factoryFont(.detailStrong).foregroundStyle(theme.text(.attention))
    }
  }

  @ViewBuilder
  private func dock(_ presentation: ApprovalPresentation, proxy: ScrollViewProxy) -> some View {
    switch approval.standing {
    case .open where approval.command.state == .ready:
      if !(atDecision && dynamicTypeSize.isAccessibilitySize) {
        PhoneDock(note: dynamicTypeSize.isAccessibilitySize ? nil : presentation.dockNote, tone: presentation.dockTone) {
          if !atDecision { Button("Go to decision") { proxy.scrollTo("decide", anchor: .top) }.buttonStyle(PhoneButtonStyle(.secondary)) }
        }
      }
    case .unsettled, .decided, .changed, .closedElsewhere:
      PhoneDock(note: presentation.dockNote, tone: presentation.dockTone) {
        Button("Back to list") { dismiss() }.buttonStyle(PhoneButtonStyle(.secondary))
      }
    default: EmptyView()
    }
  }
}
