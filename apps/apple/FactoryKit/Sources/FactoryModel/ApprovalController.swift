import Foundation
import Observation

/// One request that the owner reads and decides. It is bound to the digest that was opened: a decision is never made
/// about another one.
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
  /// How the factory wants the approval confirmed. Nil until `prepare`.
  public private(set) var question: ApprovalQuestion?
  /// Why `prepare` got no question. It is not asked again by itself, so a screen shows its `textOnce`.
  public private(set) var questionProblem: SourceProblem?

  @ObservationIgnored let board: ScreenController<Board>
  @ObservationIgnored private let source: any FactorySource

  /// `board` is the one that the request was opened from. It has to go on running: a decision needs it, too.
  public convenience init(_ approval: ApprovalSummary, board: ScreenController<Board>, _ source: any FactorySource) {
    self.init(approval.id, digest: approval.digest, board: board, source)
  }
  /// For a request that is no longer listed, from a command of before.
  public init(_ id: ApprovalID, digest: Digest, board: ScreenController<Board>, _ source: any FactorySource) {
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

  /// It is worked out anew for each question, with the time of that moment. So what a button showed is checked again
  /// right before anything is sent.
  public var standing: Standing {
    if command.state == .ready, let problem = command.problem { return .failed(problem) }
    return Self.standing(
      of: id, digest: digest, command: command.state, board: board.state, card: card.state, takes: source.takes(.approve) || source.takes(.reject),
      at: card.now())
  }
  /// The one place that says whether a decision may be offered: the board, the card and the clock have to agree.
  static func standing(
    of id: ApprovalID, digest: Digest, command: CommandState, board: ScreenState<Board>,
    card: ScreenState<ApprovalCard>, takes: Bool, at now: Date
  ) -> Standing {
    if command.isUnsettled { return .unsettled }
    if case .done = command { return .decided }
    guard let shown = card.value else {
      if case .failed(let problem) = card { return problem == .gone ? .closedElsewhere(.unknown) : .failed(problem) }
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
  /// Nobody approves a change that can't be read.
  public var canApprove: Bool {
    if canDecide, source.takes(.approve), case .shown = card.state.value?.change { true } else { false }
  }

  /// Whether the approval of exactly this digest can still be taken back, once the owner has
  /// seen how the last command ended.
  public var canWithdraw: Bool {
    guard command.state == .ready, command.problem == nil, card.state.isFresh(at: card.now()),
      let shown = card.state.value, shown.digest == digest
    else { return false }
    return shown.isWithdrawable && source.takes(.withdraw)
  }

  /// Whether exactly this is still offered. A confirmation shows its button by it and closes when it turns false.
  /// `approve`, `reject` and `withdraw` ask it again right before they send.
  public func offers(_ action: FactoryCommand.Action) -> Bool {
    switch action {
    case .approve(id, digest: digest, let code): canApprove && question.map { ($0 == .code) == (code != nil) } ?? false
    case .reject(id, digest: digest, reason: _): canReject
    case .withdraw(id, digest: digest): canWithdraw
    default: false
    }
  }

  /// Asks how the approval has to be confirmed. The screen then asks the owner for that.
  public func prepare() async {
    guard canApprove else { return }
    // Until the answer comes, none from before stands in for it.
    (question, questionProblem) = (nil, nil)
    do throws(SourceProblem) {
      let asked = try await source.question(for: id, digest: digest)
      // The answer can come after the request has moved on.
      question = canApprove ? asked : nil
    } catch {
      questionProblem = error
    }
  }
  /// The owner has confirmed exactly this digest. Without a question, or without the code it asks for, nothing is sent.
  /// Each of these three is false when it was no longer offered, and then nothing was sent.
  @discardableResult
  public func approve(code: String? = nil) async -> Bool { await send(.approve(id, digest: digest, code: code)) }
  @discardableResult
  public func reject(reason: String) async -> Bool { await send(.reject(id, digest: digest, reason: reason)) }
  @discardableResult
  public func withdraw() async -> Bool { await send(.withdraw(id, digest: digest)) }

  private func send(_ action: FactoryCommand.Action) async -> Bool {
    guard offers(action) else { return false }
    question = nil
    await command.send(action)
    await card.refresh()
    return true
  }
}
