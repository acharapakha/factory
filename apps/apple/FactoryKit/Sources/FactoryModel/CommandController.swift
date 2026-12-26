import Foundation
import Observation

/// Sends one command at a time and keeps what became of it.
@MainActor @Observable
public final class CommandController {
  public private(set) var state = CommandState.ready
  @ObservationIgnored private let source: any FactorySource

  public init(_ source: any FactorySource) { self.source = source }

  /// Whether a screen offers commands at all.
  public var isAvailable: Bool { source.takesCommands }

  /// Does nothing while another command is on its way.
  public func send(_ action: FactoryCommand.Action) async {
    let command = FactoryCommand(action)
    if state.apply(.send(command)) { await deliver(command) }
  }
  /// Sends the command whose answer was lost once more, with its ID. If it had arrived, the factory gives the old answer.
  public func sendAgain() async {
    if state.apply(.sendAgain), let command = state.command { await deliver(command) }
  }
  public func dismiss() { state.apply(.dismiss) }

  /// Asks what became of a command that is not settled. A view starts it with `.task`.
  public func run() async {
    await settle()
    for await _ in source.changes() { await settle() }
  }

  private func deliver(_ command: FactoryCommand) async {
    do throws(AnswerLost) {
      state.apply(.answered(try await source.send(command)))
    } catch {
      state.apply(.noAnswer)
    }
  }
  private func settle() async {
    switch state {
    case .accepted(let command), .answerUnknown(let command):
      let answer = try? await source.outcome(of: command)
      // Another command can be on its way by now.
      if let answer, state.command == command { state.apply(.answered(answer)) }
    case .ready, .sending, .done, .refused: break
    }
  }
}
