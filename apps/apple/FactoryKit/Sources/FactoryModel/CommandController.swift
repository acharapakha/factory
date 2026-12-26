import Foundation
import Observation

/// Sends one command at a time and keeps what became of it.
@MainActor @Observable
public final class CommandController {
  public private(set) var state = CommandState.ready
  @ObservationIgnored private let source: any FactorySource
  @ObservationIgnored private let subject: FactoryCommand.Subject?

  /// It takes up a command from before that is not settled: one about `subject`, or any without that.
  public init(_ source: any FactorySource, about subject: FactoryCommand.Subject? = nil) {
    self.source = source
    self.subject = subject
  }

  /// Whether a screen offers commands at all.
  public var isAvailable: Bool { source.takesCommands }
  public func offers(_ kind: FactoryCommand.Kind) -> Bool { source.takes(kind) }

  /// Does nothing while another command is not settled.
  public func send(_ action: FactoryCommand.Action) async {
    let command = FactoryCommand(action)
    guard state.apply(.send(command)) else { return }
    do throws(AnswerLost) {
      state.apply(.answered(command.id, try await source.send(command)))
    } catch {
      state.apply(.noAnswer(command.id))
      await ask()
    }
  }
  /// The owner has seen how it ended.
  public func dismiss() { state.apply(.dismiss) }
  /// The owner no longer waits for the answer and can decide anew. When this device can't forget it now, it stays.
  public func giveUp() async {
    guard let command = state.command, state.isUnsettled else { return }
    if await source.forget(command), state.command == command { state.apply(.giveUp) }
  }

  /// Takes up a command from before, and asks what became of one that is not settled. It never sends.
  public func ask() async {
    if state == .ready {
      let command = await source.unsettled().first { subject == nil || $0.action.subject == subject }
      if let command { state.apply(.found(command)) }
    }
    switch state {
    case .accepted(let command), .answerUnknown(let command), .unresolved(let command, _):
      do throws(SourceProblem) {
        let answer = try await source.outcome(of: command)
        state.apply(answer.map { .answered(command.id, $0) } ?? .unresolved(command.id, .notKnown))
      } catch {
        state.apply(.unresolved(command.id, .notAsked(error)))
      }
    case .ready, .sending, .done, .refused: break
    }
  }

  /// Asks again and again. A view starts it with `.task`.
  public func run() async {
    await ask()
    for await _ in source.changes() { await ask() }
  }
}
