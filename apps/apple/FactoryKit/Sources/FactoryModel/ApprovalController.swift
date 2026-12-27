import Foundation
import Observation

/// One request that the owner reads and decides. It is bound to the digest that was opened: a decision is never made
/// about another one. `FactoryDesk` makes it, and only a confirmation of that desk sends one.
@MainActor @Observable
public final class ApprovalController {
  public enum Standing: Hashable, Sendable {
    case loading
    case failed(SourceProblem)
    /// It waits, and what is on the screen is what a decision would be about.
    case open
    /// Shown, but nothing can be decided at the moment.
    case notNow(Hold)
    /// The same request asks for something else now. The owner has to open it anew.
    case changed
    /// It is closed, and nothing that was sent from here and is still shown says so.
    case closedElsewhere(ApprovalEnd)
    /// A command about it was sent from here, and its end is not known. This says more than any request that is gone or
    /// looks closed, for that may be the command's own doing.
    case unsettled
    /// Decided here.
    case decided
  }
  public enum Hold: Hashable, Sendable {
    /// The answer is old.
    case stale
    /// The factory takes no decision on it now.
    case notDecidable
    /// This app can't send a decision yet. The terminal can.
    case notFromHere
  }

  public let id: ApprovalID
  public let digest: Digest
  public let card: ScreenController<ApprovalCard>
  public let command: CommandController
  /// As it was listed. Nil when only an approval from before is known, and as soon as this login may not read the request
  /// or the project: what was kept before a loss of access is never shown again.
  public var listed: ApprovalSummary? {
    if [.gone, .signedOut].contains(card.state.problem) { return nil }
    if openedAt == source.boardReads.losses { return original }
    return board.state.value?.approvals.first { $0.id == id && $0.digest == digest }
  }
  private let original: ApprovalSummary?
  private let openedAt: Int

  @ObservationIgnored let board: ScreenController<Board>
  @ObservationIgnored private let source: any FactorySource

  /// `board` is the one that the request was opened from. It has to go on running: a decision needs it, too.
  convenience init(_ approval: ApprovalSummary, board: ScreenController<Board>, _ source: any FactorySource) {
    self.init(approval.id, digest: approval.digest, listed: approval, board: board, source)
  }
  init(
    _ id: ApprovalID, digest: Digest, listed: ApprovalSummary? = nil, board: ScreenController<Board>,
    _ source: any FactorySource
  ) {
    original = listed
    openedAt = source.boardReads.losses
    self.id = id
    self.digest = digest
    self.board = board
    self.source = source
    card = .approval(id, source)
    command = CommandController(source, about: .approval(id))
  }

  /// A view starts it with `.task`.
  public func run() async {
    async let settling: Void = command.run()
    await card.run()
    await settling
  }

  public var outsideTitle: OutsideTitle? { listed?.outsideTitle ?? card.state.value?.outsideTitle }
  /// What was done from here, as long as no card was asked for later. It says more than the older card that is shown. A
  /// later card counts also after it was taken away, and whoever may not read the project now is told nothing.
  private var newer: FactoryCommand.Kind? {
    guard let done = command.done, done.digest == digest, source.boardReads.problem == nil else { return nil }
    return card.lastAnswered.map { $0 >= done.at } ?? false ? nil : done.kind
  }
  /// How it was closed, by the newest that is known. Nil while it waits.
  public var end: ApprovalEnd? {
    switch newer {
    case .approve: .approved
    case .reject: .denied
    case .withdraw: .withdrawn
    case .start, .resume, .cancel, nil: card.state.value?.end
    }
  }

  /// It is worked out anew for each question, with the time of that moment. So what a button showed is checked again
  /// right before anything is sent.
  public var standing: Standing {
    if command.state == .ready, let problem = command.problem { return .failed(problem) }
    return Self.standing(
      of: id, digest: digest, command: command.state, board: board.state, card: card.state,
      newer: newer == nil ? nil : end, takes: source.takes(.approve) || source.takes(.reject), at: card.now())
  }
  /// The one place that says whether a decision may be offered: the board, the card and the clock have to agree.
  static func standing(
    of id: ApprovalID, digest: Digest, command: CommandState, board: ScreenState<Board>,
    card: ScreenState<ApprovalCard>, newer: ApprovalEnd? = nil, takes: Bool, at now: Date
  ) -> Standing {
    if command.isUnsettled { return .unsettled }
    if case .done = command { return .decided }
    if let newer { return .closedElsewhere(newer) }
    guard let shown = card.value else {
      // Without the project nobody can tell whether the request is closed.
      if case .failed(let problem) = card {
        return problem == .gone && board != .failed(.gone) ? .closedElsewhere(.unknown) : .failed(problem)
      }
      return .loading
    }
    let listed = board.value?.approvals.first { $0.id == id }
    if shown.digest != digest || (listed.map { $0.digest != digest } ?? false) { return .changed }
    if let end = shown.end { return .closedElsewhere(end) }
    if !card.isFresh(at: now) || !board.isFresh(at: now) { return .notNow(.stale) }
    guard let listed, listed.isDecidable, shown.isDecidable else { return .notNow(.notDecidable) }
    return takes ? .open : .notNow(.notFromHere)
  }
  private var canDecide: Bool { standing == .open && command.state == .ready }
  public var canReject: Bool { canDecide && source.takes(.reject) }
  /// Nobody approves a change that can't be read, or of which the viewer says that it doesn't show all.
  public var canApprove: Bool {
    guard canDecide, source.takes(.approve), case .shown(let change) = card.state.value?.change else { return false }
    return change.isComplete
  }

  /// Why the change can't be approved here although it is shown, and the way that is left.
  public var incompleteChange: String? {
    guard case .shown(let change) = card.state.value?.change, !change.isComplete else { return nil }
    let text = "This app can't show the whole change, so it can't be approved here. Read it and decide in the terminal"
    // Each value is going straight into a shell command.
    guard let project = board.state.value?.project, isID(project), isID(id.rawValue),
      digest.rawValue.wholeMatch(of: /sha256:[0-9a-f]{64}/) != nil
    else { return "\(text)." }
    return "\(text): node apps/cli/src/main.ts --project \(project) approve \(id) --full --digest \(digest)"
  }

  /// Whether the approval of exactly this digest can still be taken back, once the owner has
  /// seen how the last command ended.
  public var canWithdraw: Bool {
    guard command.state == .ready, command.problem == nil, newer == nil, card.state.isFresh(at: card.now()),
      let shown = card.state.value, shown.digest == digest
    else { return false }
    return shown.isWithdrawable && source.takes(.withdraw)
  }

  /// Whether it is approved and no card has said since that this can't be taken back. As long as that is so, the owner
  /// needs a way to it: the factory no longer lists it.
  public var mayBeWithdrawn: Bool {
    guard source.takes(.withdraw), card.state != .failed(.gone) else { return false }
    return newer.map { $0 == .approve } ?? (card.state.value?.isWithdrawable ?? false)
  }

  func send(_ action: FactoryCommand.Action) async {
    await command.send(action)
    await card.refresh()
  }
}
