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

  static func cardChip(_ card: ApprovalCard, commandState: CommandState) -> (title: String, tone: FactoryTone) {
    let pendingTone: FactoryTone = card.critical.isCriticalOrUnknown ? .danger : .attention
    if let end = card.end { return endChip(end) }
    if case .done(let cmd) = commandState {
      return switch cmd.action.kind {
      case .approve: ("Approved", .success)
      case .reject: ("Rejected", .neutral)
      case .withdraw: ("Approval taken back", .neutral)
      default: ("Closed", .neutral)
      }
    }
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
    !approval.canWithdraw && card.isWithdrawable && card.digest == approval.digest
      && approval.card.state.isFresh && approval.command.offers(.withdraw)
      && approval.command.problem == nil && !approval.command.state.isUnsettled && approval.command.state != .ready
  }
}

struct StepRow: Equatable {
  let number: Int, action: String, repository: String?, destination: String, targetRevision: String?, commit: String?, conditions: [String]
}

struct CodeFieldDraft: Equatable {
  var code = ""
  let isSecure = true
  mutating func beginPreparation() { code = "" }
  mutating func dismiss() { code = "" }
  mutating func takeForSend() -> String {
    let trimmed = code.trimmingCharacters(in: .whitespacesAndNewlines)
    code = ""
    return trimmed
  }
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

struct DecisionConfirmation: Identifiable, Equatable {
  enum Kind: Equatable { case approve(ApprovalQuestion), reject, withdraw }
  struct Facts: Equatable {
    let title: String, digest: Digest, end: ApprovalEnd?, isWithdrawable: Bool, critical: Critical, steps: [ApprovalCard.Step], warnings: [ApprovalCard.Line]
    init(_ c: ApprovalCard) { title = c.title; digest = c.digest; end = c.end; isWithdrawable = c.isWithdrawable; critical = c.critical; steps = c.steps; warnings = c.warnings }
  }
  let kind: Kind, approvalID: ApprovalID, facts: Facts
  var id: String { switch kind { case .approve(.yes): "approve-yes"; case .approve(.code): "approve-code"; case .reject: "reject"; case .withdraw: "withdraw" } }

  func action(code: String = "", reason: String = "") -> FactoryCommand.Action {
    switch kind {
    case .approve(.yes): .approve(approvalID, digest: facts.digest, code: nil)
    case .approve(.code): .approve(approvalID, digest: facts.digest, code: code)
    case .reject: .reject(approvalID, digest: facts.digest, reason: reason)
    case .withdraw: .withdraw(approvalID, digest: facts.digest)
    }
  }

  func isReadyToSend(approval: ApprovalController, code: String, reason: String) -> Bool {
    guard closureReason(approval: approval) == nil else { return false }
    let c = code.trimmingCharacters(in: .whitespacesAndNewlines), r = reason.trimmingCharacters(in: .whitespacesAndNewlines)
    return switch kind {
    case .approve(.yes), .withdraw: approval.offers(action())
    case .approve(.code): !c.isEmpty && approval.offers(action(code: c))
    case .reject: !r.isEmpty && approval.offers(action(reason: r))
    }
  }

  func closureReason(approval: ApprovalController) -> String? {
    guard let card = approval.card.state.value else { return "This request can no longer be read. Nothing was sent." }
    if case .approve(let expected) = kind, approval.question != expected { return "The confirmation challenge changed or expired. Start the approval again. Nothing was sent." }
    guard approval.offers(action()) else {
      return switch approval.standing {
      case .notNow(.stale): "The request or board data became old while you were confirming. Check now before deciding. Nothing was sent."
      case .changed: "This request changed while you were confirming. Nothing was sent."
      case .closedElsewhere(let end): "\(end.text) Nothing was sent."
      case .open where kind != .reject && !approval.canApprove: "The change can no longer be read, so approve is off. Nothing was sent."
      default: "This decision is no longer offered right now. Nothing was sent."
      }
    }
    if Facts(card) != facts { return "The request details changed while you were confirming. Read the updated card before deciding. Nothing was sent." }
    return nil
  }
}

struct ApprovalScreen: View {
  @Environment(\.factoryTheme) private var theme
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  @Environment(\.scenePhase) private var phase
  @Environment(\.dismiss) private var dismiss

  let summary: ApprovalSummary
  let board: ScreenController<Board>
  let appearance: FactoryAppearance
  @State private var approval: ApprovalController
  @State private var detail: ScreenController<ItemDetail>?
  @State private var confirmation: DecisionConfirmation?
  @State private var closedNotice: String?
  @State private var codeDraft = CodeFieldDraft()
  @State private var rejectReason = ""
  @State private var isPreparing = false
  @State private var prepareTurn = 0
  @State private var atDecision = false

  init(summary: ApprovalSummary, board: ScreenController<Board>, source: any FactorySource, appearance: FactoryAppearance) {
    self.summary = summary; self.board = board; self.appearance = appearance
    _approval = State(initialValue: ApprovalController(summary, board: board, source))
    _detail = State(initialValue: summary.item.map { .detail(of: $0, source) })
  }

  var body: some View {
    let presentation = ApprovalPresentation.forState(
      standing: approval.standing, card: approval.card.state.value, commandState: approval.command.state, canWithdraw: approval.canWithdraw)
    ScrollViewReader { proxy in
      PhoneScroll {
        StaleBanner(state: approval.card.state, isAsking: approval.card.isAsking) { await approval.card.refresh() }
        if approval.card.state.isFresh { StaleBanner(state: board.state, isAsking: board.isAsking) { await board.refresh() } }
        CommandStatusBanner(controller: approval.command)
        ConfirmationClosedBanner(message: $closedNotice)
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
    .onChange(of: approval.standing) { syncConfirmation() }
    .onChange(of: approval.canApprove) { syncConfirmation() }
    .onChange(of: approval.canReject) { syncConfirmation() }
    .onChange(of: approval.canWithdraw) { syncConfirmation() }
    .onChange(of: approval.question) { syncConfirmation() }
    .onChange(of: approval.card.state) { syncConfirmation() }
    .sheet(item: $confirmation, onDismiss: { codeDraft.dismiss() }) { active in
      FactoryThemeRoot(appearance: appearance) {
        if let card = approval.card.state.value { decisionSheet(active, card: card, warning: presentation.irreversibleWarning) }
      }
    }
  }

  private func closeConfirmation(notice: String? = nil) {
    confirmation = nil; codeDraft.dismiss()
    if let notice { closedNotice = notice }
  }

  private func syncConfirmation() {
    if let active = confirmation, let reason = active.closureReason(approval: approval) { closeConfirmation(notice: reason) }
  }

  private func startApprovePreparation() {
    codeDraft.beginPreparation(); closedNotice = nil; prepareTurn += 1
    let turn = prepareTurn
    isPreparing = true
    Task {
      await approval.prepare()
      guard turn == prepareTurn else { return }
      isPreparing = false
      guard let question = approval.question, let card = approval.card.state.value else { return }
      let next = DecisionConfirmation(kind: .approve(question), approvalID: summary.id, facts: .init(card))
      if next.closureReason(approval: approval) == nil { confirmation = next }
    }
  }

  @ViewBuilder
  private func cardBody(presentation: ApprovalPresentation) -> some View {
    switch approval.card.state {
    case .loading: LoadingCard("Reading approval card…")
    case .failed(.gone) where approval.standing == .unsettled:
      FactoryCard(tone: .attention) {
        Text(verbatim: summary.title).factoryFont(.h3).foregroundStyle(theme.heading)
        Text("This request is no longer open while the app checks what became of your decision. Do not decide again until the outcome is known.")
          .factoryFont(.body).foregroundStyle(theme.text).fixedSize(horizontal: false, vertical: true)
      }
      digestFooter(summary.digest)
    case .failed(.gone) where approval.standing == .decided:
      let isApproved: Bool = if case .done(let cmd) = approval.command.state { cmd.action.kind == .approve } else { false }
      FactoryCard(tone: isApproved ? .success : nil) {
        Text(verbatim: summary.title).factoryFont(.h3).foregroundStyle(theme.heading)
        Text("Your decision was recorded and this request is closed.").factoryFont(.body).foregroundStyle(theme.text)
      }
      digestFooter(summary.digest)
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
    let chip = ApprovalPresentation.cardChip(card, commandState: approval.command.state)
    FactoryStateChip(chip.title, tone: chip.tone)
    Text(verbatim: card.title).factoryFont(.h2).foregroundStyle(theme.heading).fixedSize(horizontal: false, vertical: true)
    Text("Asked at \(Clock.short(summary.askedAt))").factoryFont(.detail).foregroundStyle(theme.textSecondary)
    if !card.isPending, approval.canWithdraw {
      withdrawPrompt(card)
    } else if !card.isPending, ApprovalPresentation.needsAckBeforeWithdraw(card: card, approval: approval) {
      FactoryBanner(
        tone: .attention, title: "Approval can still be taken back",
        message: "Tap OK above to acknowledge the previous result before taking back this approval.")
    }
    if let itemID = summary.item {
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
    ChangeDiffSlot(change: card.change, appearance: appearance)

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
  private func withdrawPrompt(_ card: ApprovalCard) -> some View {
    VStack(alignment: .leading, spacing: FactorySpacing.sm) {
      FactoryBanner(
        tone: .attention, title: "Approval can still be taken back",
        message: ApprovalPresentation.withdrawConsequence)
      Button("Take back approval…") {
        closedNotice = nil
        confirmation = DecisionConfirmation(kind: .withdraw, approvalID: summary.id, facts: .init(card))
      }.buttonStyle(PhoneButtonStyle(.danger))
    }
  }

  @ViewBuilder
  private func decisionSection(_ card: ApprovalCard, presentation: ApprovalPresentation) -> some View {
    let showsTopWithdraw = !card.isPending && approval.canWithdraw
    if approval.canApprove || approval.canReject || (!showsTopWithdraw && approval.canWithdraw) || approval.standing == .open || approval.standing == .notNow(.stale) {
      SectionHeading(title: "Your decision")
    }
    if approval.standing == .open {
      FactoryBanner(tone: card.critical.isCriticalOrUnknown ? .danger : .attention, title: "Before you decide", message: presentation.irreversibleWarning)
    }
    if let problem = approval.questionProblem {
      FactoryBanner(tone: .danger, title: "Could not start confirmation", message: problem.textOnce)
    }
    if approval.canApprove {
      Button(isPreparing ? "Checking confirmation…" : "Approve…") {
        startApprovePreparation()
      }.buttonStyle(PhoneButtonStyle(.primary)).disabled(isPreparing)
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
    if approval.canReject {
      Button("Reject and end item…") {
        closedNotice = nil; rejectReason = ""
        confirmation = DecisionConfirmation(kind: .reject, approvalID: summary.id, facts: .init(card))
      }.buttonStyle(PhoneButtonStyle(.danger))
    }
    if !showsTopWithdraw, approval.canWithdraw {
      withdrawPrompt(card)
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
        PhoneDock(note: presentation.dockNote, tone: presentation.dockTone) {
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

  private func sheetRequestCard(_ card: ApprovalCard) -> some View {
    FactoryCard {
      Text(verbatim: card.title).factoryFont(.bodyStrong).foregroundStyle(theme.heading)
      FactoryKeyValueRow("Request digest", value: String(card.digest.rawValue.prefix(19)), monospacedValue: true)
    }
  }

  private func submitSheet(_ active: DecisionConfirmation, send: @escaping () async -> Bool) {
    if let reason = active.closureReason(approval: approval) { closeConfirmation(notice: reason); return }
    closeConfirmation()
    Task {
      if await !send() {
        closedNotice = active.closureReason(approval: approval) ?? "This decision is no longer offered right now. Nothing was sent."
      }
      await board.refresh()
    }
  }

  @ViewBuilder
  private func decisionSheet(_ active: DecisionConfirmation, card: ApprovalCard, warning: String) -> some View {
    let ready = active.isReadyToSend(approval: approval, code: codeDraft.code, reason: rejectReason)
    switch active.kind {
    case .withdraw:
      PhoneSheet(title: "Take back approval", onClose: { closeConfirmation() }) {
        Text("Take back this approval?").factoryFont(.h2).foregroundStyle(theme.heading)
        FactoryBanner(tone: .attention, title: "Only before shipping begins", message: ApprovalPresentation.withdrawConsequence)
        sheetRequestCard(card)
        Button("Take back approval") { submitSheet(active) { await approval.withdraw() } }
          .buttonStyle(PhoneButtonStyle(.danger)).disabled(!ready)
      }
    case .approve(let question):
      let steps = StepPresentation.rows(for: card.steps, lines: card.lines)
      PhoneSheet(title: "Confirm approval", onClose: { closeConfirmation() }) {
        Text("Approve this change?").factoryFont(.h2).foregroundStyle(theme.heading)
        FactoryBanner(
          tone: card.critical.isCriticalOrUnknown ? .danger : .attention,
          title: card.critical.isCriticalOrUnknown ? "Critical — cannot be undone" : "Confirm exact request",
          message: warning)
        if !card.warnings.isEmpty {
          FactoryBanner(tone: .attention, title: "Warnings on this request", message: card.warnings.map(\.text).joined(separator: "\n"))
        }
        sheetRequestCard(card)
        if !steps.isEmpty { stepsCard(steps) }
        if question == .code {
          PhoneField(label: "One-time authenticator code", prompt: "6-digit code", text: $codeDraft.code, isSecure: codeDraft.isSecure)
        }
        Button("Confirm approval") {
          let c: String? = question == .code ? codeDraft.takeForSend() : nil
          submitSheet(active) { await approval.approve(code: c) }
        }.buttonStyle(PhoneButtonStyle(.primary)).disabled(!ready)
      }
    case .reject:
      let trimmedReason = rejectReason.trimmingCharacters(in: .whitespacesAndNewlines)
      PhoneSheet(title: "Confirm rejection", onClose: { closeConfirmation() }) {
        Text("Reject and end item?").factoryFont(.h2).foregroundStyle(theme.heading)
        FactoryBanner(tone: .danger, title: "Cannot be undone", message: ApprovalPresentation.rejectConsequence)
        sheetRequestCard(card)
        PhoneField(label: "Reason (required)", prompt: "Why reject this change?", text: $rejectReason, multiline: true)
        Button("Reject and end item") { submitSheet(active) { await approval.reject(reason: trimmedReason) } }
          .buttonStyle(PhoneButtonStyle(.danger)).disabled(!ready)
      }
    }
  }
}
