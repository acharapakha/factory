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
    /// Somebody or something else has closed it.
    case closedElsewhere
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
  /// Why `prepare` got no question.
  public private(set) var questionProblem: SourceProblem?

  @ObservationIgnored private let source: any FactorySource

  public init(_ approval: ApprovalSummary, _ source: any FactorySource) {
    id = approval.id
    digest = approval.digest
    self.source = source
    card = .approval(approval.id, source)
    command = CommandController(source)
  }

  /// A view starts it with `.task`.
  public func run() async {
    async let settling: Void = command.run()
    await card.run()
    await settling
  }

  public var standing: Standing {
    if case .done = command.state { return .decided }
    guard let shown = card.state.value else {
      if case .failed(let problem) = card.state { return problem == .gone ? .closedElsewhere : .failed(problem) }
      return .loading
    }
    if shown.digest != digest { return .changed }
    if !shown.isPending { return .closedElsewhere }
    if !card.state.isFresh { return .notNow(.stale) }
    if !source.takesCommands { return .notNow(.notFromHere) }
    return shown.isDecidable ? .open : .notNow(.notDecidable)
  }
  public var canReject: Bool { standing == .open && command.state == .ready }
  /// Nobody approves a change that can't be read.
  public var canApprove: Bool {
    if canReject, case .shown = card.state.value?.change { true } else { false }
  }

  /// Asks how the approval has to be confirmed. The screen then asks the owner for that.
  public func prepare() async {
    guard canApprove else { return }
    questionProblem = nil
    do throws(SourceProblem) {
      question = try await source.question(for: id, digest: digest)
    } catch {
      questionProblem = error
    }
  }
  /// The owner has confirmed exactly this digest. Without a question, or without the code it asks for, nothing is sent.
  public func approve(code: String? = nil) async {
    guard canApprove, let question, (question == .code) == (code != nil) else { return }
    self.question = nil
    await command.send(.approve(id, digest: digest, code: code))
    await card.refresh()
  }
  public func reject(reason: String) async {
    guard canReject else { return }
    await command.send(.reject(id, digest: digest, reason: reason))
    await card.refresh()
  }
}
