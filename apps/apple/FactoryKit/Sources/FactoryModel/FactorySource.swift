/// Why a question to the factory has no answer.
public enum SourceProblem: Error, Hashable, Sendable {
  /// The factory can't be reached from here.
  case offline
  /// There is no login, or it is no longer valid.
  case signedOut
  /// It answered, but with nothing that can be used, or too late.
  case noAnswer
  /// What was asked for is not there, or not for this login.
  case gone
  /// What this device keeps, the login or a command, can't be read now, for example while the device is locked.
  case loginUnavailable
  /// This app is too old for the factory, or the factory for this app.
  case versionsDiffer
}

/// A command left this device, and nothing says whether it arrived.
public struct AnswerLost: Error, Hashable, Sendable {
  public init() {}
}

public enum QueueRefresh: Sendable {
  /// The factory asks the tracker only when its answer is old.
  case whenOld
  /// The tracker is asked now, at most once a minute for everybody.
  case now
}

/// All that a screen knows of the factory. The screens are the same for the made-up source and for the real one.
/// Every call can take seconds, runs off the main actor and does no work that a view would have to repeat.
public protocol FactorySource: Sendable {
  /// One per source, shared across windows of the same project.
  var boardReads: BoardReads { get }
  func board() async throws(SourceProblem) -> Board
  func approval(_ id: ApprovalID) async throws(SourceProblem) -> ApprovalCard
  func detail(of item: ItemID) async throws(SourceProblem) -> ItemDetail
  func queue(_ refresh: QueueRefresh) async throws(SourceProblem) -> TicketQueue
  /// What the ticket says now, with the mark of exactly this text.
  func text(of ticket: TicketKey) async throws(SourceProblem) -> TicketAnswer

  /// Gives a sign whenever it is worth asking again, until the reader stops. Each call gives a stream of its own.
  func changes() -> AsyncStream<Void>

  /// Whether this command can be sent through this source. Without that a screen shows what waits and says where to
  /// decide.
  func takes(_ kind: FactoryCommand.Kind) -> Bool
  /// How the factory wants this request confirmed. It can start a question there that ends after some minutes.
  func question(for approval: ApprovalID, digest: Digest) async throws(SourceProblem) -> ApprovalQuestion
  /// The owner left a confirmation without sending it.
  func discardQuestion(for approval: ApprovalID) async
  /// Notes the command on this device and sends it, once. What surely never left is refused with `notSent`.
  func send(_ command: FactoryCommand) async throws(AnswerLost) -> CommandAnswer
  /// What became of a command, or nil when the factory gives no receipt for it. This never sends it, and the command
  /// stays noted: when the owner has seen its end, `forget` is called.
  func outcome(of command: FactoryCommand) async throws(SourceProblem) -> CommandAnswer?
  /// Commands that were sent, also before this start of the app, and whose end the owner has not seen. They hold no code and no
  /// reason. It throws when this device can't say.
  func unsettled() async throws(SourceProblem) -> [FactoryCommand]
  /// No longer keeps it as unsettled. False when this device can't do that now.
  func forget(_ command: FactoryCommand) async -> Bool
}
extension FactorySource {
  public func discardQuestion(for approval: ApprovalID) async {}
  public var takesCommands: Bool { FactoryCommand.Kind.allCases.contains(where: takes) }
}
