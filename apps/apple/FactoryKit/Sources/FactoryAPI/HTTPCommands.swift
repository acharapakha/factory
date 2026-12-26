import FactoryModel
import Foundation

/// A project that this login may see, with what the factory does for it there.
public struct FactoryProject: Identifiable, Hashable, Sendable {
  public let id: String
  public let name: String
  let operations: Set<String>
}

extension FactoryCommand.Kind {
  /// What the factory has to offer for it. The first is the command itself.
  var operations: [String] {
    switch self {
    case .approve: ["SubmitApprovalDecision", "IssueApprovalChallenge", "GetApprovalQuestion", "GetApproval"]
    case .reject: ["SubmitApprovalDecision", "GetApproval"]
    case .withdraw: ["WithdrawApproval", "GetApproval"]
    case .start: ["SubmitIntake"]
    case .resume: ["ResumeWork", "GetWorkStatus"]
    case .cancel: ["CancelWork", "GetWorkStatus"]
    }
  }
}

extension HTTPSource {
  /// Asks a factory for its projects and what each of them offers.
  static func discover(_ transport: Transport) async throws(SourceProblem) -> [FactoryProject] {
    func isOurs(_ versions: Wire.VersionsResponse) -> Bool {
      versions.families.contains { $0.family == "public" && $0.majors.contains(1) }
    }
    let known = try await transport.ask(Wire.getCapabilities())
    guard isOurs(known.versions) else { throw .versionsDiffer }
    var projects: [FactoryProject] = []
    for id in known.authorizedChoices {
      let project = try await transport.ask(Wire.getProjectCapabilities(projectId: id))
      guard isOurs(project.versions) else { throw .versionsDiffer }
      guard project.projectId == id else { throw .noAnswer }
      projects.append(
        FactoryProject(id: id, name: written(project.name), operations: Set(project.operations.map(\.word))))
    }
    return projects
  }

  public nonisolated func takes(_ kind: FactoryCommand.Kind) -> Bool {
    saved != nil && (kind.operations + ["GetCommand"]).allSatisfy(operations.contains)
  }

  /// Begins a confirmation. This decides nothing, so it is not kept: the next one replaces it.
  public func question(for id: ApprovalID, digest: Digest) async throws(SourceProblem) -> ApprovalQuestion {
    confirmations[id] = nil
    let command = UUID()
    let begin = Wire.issueApprovalChallenge(
      projectId: project, id: id.rawValue, command: command, payload: .init(expectedDigest: digest.rawValue))
    switch await transport.send(begin) {
    case .receipt(let receipt):
      guard isSound(receipt, command, begin.operation), receipt.disposition == .known(.applied) else { throw .noAnswer }
    case .refused(let code): throw ["access_denied", "stale_revision"].contains(code) ? .gone : .noAnswer
    case .notSent(let problem): throw problem
    case .lost: throw .noAnswer
    }
    let asked = try await transport.ask(Wire.getApprovalQuestion(projectId: project, id: id.rawValue))
    guard asked.projectId == project, asked.approvalId == id.rawValue, asked.state == .known(.issued) else {
      throw .noAnswer
    }
    guard case .known(let method) = asked.method else { throw .versionsDiffer }
    confirmations[id] = Confirmation(digest: digest, challenge: asked.challengeId)
    return method == .yes ? .yes : .code
  }

  public func send(_ command: FactoryCommand) async throws(AnswerLost) -> CommandAnswer {
    guard takes(command.action.kind), let saved else { return .refused(.notOffered) }
    let go: @Sendable () async -> Transport.Sent
    switch await prepared(command) {
    case .success(let ready): go = ready
    case .failure(let refusal): return .refused(refusal.why)
    }
    // From here to the note nothing waits, so no other command can come in between.
    do {
      if let earlier = try saved.all().own.first(where: { $0.action.subject == command.action.subject }) {
        // The same one was sent already. Only its receipt can tell more.
        if earlier.id == command.id { throw AnswerLost() }
        return .refused(.earlierUnsettled)
      }
      try saved.keep(command)
    } catch let lost as AnswerLost {
      throw lost
    } catch {
      return .refused(.notSaved)
    }
    underWay.insert(command.id)
    defer { underWay.remove(command.id) }
    let answer: CommandAnswer
    switch await go() {
    case .receipt(let receipt):
      guard let said = await self.answer(receipt, to: command) else { throw AnswerLost() }
      answer = said
    case .refused(let code): answer = .refused(await refusal(code, of: command.action))
    case .notSent(let problem): answer = .refused(.notSent(problem))
    case .lost: throw AnswerLost()
    }
    // When the note can't be removed now, the next start asks for the receipt once more.
    if answer != .accepted { _ = forget(command) }
    return answer
  }

  public func outcome(of command: FactoryCommand) async throws(SourceProblem) -> CommandAnswer? {
    asked[command.id] = .now
    let receipt: Wire.CommandReceipt
    do throws(SourceProblem) {
      receipt = try await transport.ask(Wire.getCommand(projectId: project, commandId: command.id.wire))
    } catch {
      if error == .gone { return nil }
      throw error
    }
    guard let answer = await answer(receipt, to: command) else { throw .noAnswer }
    return answer
  }

  /// One that is on its way is not among them: whoever sent it waits for the answer.
  public func unsettled() throws(SourceProblem) -> [FactoryCommand] {
    try noted().own.filter { !underWay.contains($0.id) }
  }
  public func forget(_ command: FactoryCommand) -> Bool { (try? saved?.remove(command)) != nil }

  /// Those that no screen has asked about for a while.
  func unattended() throws(SourceProblem) -> [FactoryCommand] {
    try unsettled().filter { command in asked[command.id].map { .now - $0 > every * 4 } ?? true }
  }
  /// What was noted with an earlier login belongs to this one, too, when the factory shows it the receipt: it does so
  /// only for whoever sent the command.
  func claimed() async throws(SourceProblem) -> SavedCommands.Found {
    for command in try noted().others where (try? await outcome(of: command)) != nil {
      do { try saved?.keep(command) } catch { throw .loginUnavailable }
    }
    return try noted()
  }
  private func noted() throws(SourceProblem) -> SavedCommands.Found {
    do { return try saved?.all() ?? .init() } catch { throw .loginUnavailable }
  }

  // MARK: What is sent

  private struct NotReady: Error { let why: Refusal }
  private typealias Ready = Result<@Sendable () async -> Transport.Sent, NotReady>

  private func prepared(_ command: FactoryCommand) async -> Ready {
    func ready<Payload>(_ write: Write<Payload>, confirmed: Transport.Confirmed? = nil) -> Ready {
      .success { [transport] in await transport.send(write, confirmed: confirmed) }
    }
    switch command.action {
    case .approve(let id, let digest, let code):
      guard let confirmation = confirmations.removeValue(forKey: id), confirmation.digest == digest else {
        return .failure(NotReady(why: .confirmationOver))
      }
      let proof = code ?? "yes"
      guard proof.utf8.allSatisfy({ (0x21...0x7e).contains($0) && $0 != UInt8(ascii: ",") }), !proof.isEmpty else {
        return .failure(NotReady(why: .wrongCode))
      }
      return ready(
        Wire.submitApprovalDecision(
          projectId: project, id: id.rawValue, command: command.id,
          payload: .init(expectedDigest: digest.rawValue, decision: .known(.approve), note: nil)),
        confirmed: .init(challenge: confirmation.challenge, proof: proof))
    case .reject(let id, let digest, let reason):
      return ready(
        Wire.submitApprovalDecision(
          projectId: project, id: id.rawValue, command: command.id,
          payload: .init(expectedDigest: digest.rawValue, decision: .known(.deny), note: reason)))
    case .withdraw(let id, let digest):
      return ready(
        Wire.withdrawApproval(
          projectId: project, id: id.rawValue, command: command.id, payload: .init(expectedDigest: digest.rawValue)))
    case .start(let ticket):
      return ready(
        Wire.submitIntake(
          projectId: project, command: command.id, payload: .init(ticketRef: ticket.rawValue, workType: nil)))
    case .resume(let id), .cancel(let id, _):
      let work: Wire.WorkStatus
      do throws(SourceProblem) {
        work = try await transport.ask(Wire.getWorkStatus(projectId: project, id: id.rawValue))
      } catch {
        return .failure(NotReady(why: .notSent(error)))
      }
      guard work.projectId == project, work.itemId == id.rawValue, let revision = work.revision else {
        return .failure(NotReady(why: .notSent(.noAnswer)))
      }
      if case .cancel(_, let reason) = command.action {
        return ready(
          Wire.cancelWork(
            projectId: project, id: id.rawValue, command: command.id, expectedRevision: revision,
            payload: .init(target: .item, reason: reason)))
      }
      // A run that is still being stopped takes the command right after that.
      let runs = if case .known(let known) = work.tasks { known.items.compactMap(\.run) } else { [Wire.WorkStatus.Tasks.Known.Item.Run]() }
      let stopped = runs.filter { ["stopping", "stopped"].contains($0.phase.word) }
      guard stopped.count == 1 else {
        return .failure(NotReady(why: .other(code: stopped.isEmpty ? "no_stopped_run" : "several_stopped_runs")))
      }
      return ready(
        Wire.resumeWork(
          projectId: project, id: id.rawValue, command: command.id, expectedRevision: revision,
          payload: .init(target: .run(.init(runId: stopped[0].runId)))))
    }
  }

  // MARK: What comes back

  /// Whether a receipt is about this command and keeps the contract's rule: it holds a decline exactly when it is
  /// declined, names no result then, and names one when it is applied.
  private func isSound(_ receipt: Wire.CommandReceipt, _ command: UUID, _ operation: String) -> Bool {
    guard receipt.projectId == project, receipt.commandId == command.wire, receipt.operationName == operation else {
      return false
    }
    return switch receipt.disposition {
    case .known(.accepted): receipt.decline == nil
    case .known(.applied): receipt.decline == nil && receipt.resultingRef != nil
    case .known(.declined): receipt.decline != nil && receipt.resultingRef == nil
    case .other: false
    }
  }
  /// Nil for a receipt that settles nothing.
  private func answer(_ receipt: Wire.CommandReceipt, to command: FactoryCommand) async -> CommandAnswer? {
    guard isSound(receipt, command.id, command.action.kind.operations[0]) else { return nil }
    switch receipt.disposition {
    case .known(.accepted): return .accepted
    case .known(.applied): return .done
    case .known(.declined): return .refused(await refusal(receipt.decline?.code.word ?? "declined", of: command.action))
    case .other: return nil
    }
  }

  /// The factory has one code for several things, so it is asked what is so now.
  private func refusal(_ code: String, of action: FactoryCommand.Action) async -> Refusal {
    switch (action, code) {
    case (.approve(let id, _, _), "stale_revision"), (.reject(let id, _, _), "stale_revision"):
      let now = try? await transport.ask(Wire.getApproval(projectId: project, id: id.rawValue))
      return now.map { $0.state != .known(.pending) } == true ? .decidedElsewhere : .changed
    case (.approve(_, _, .some), "invalid_request"), (.approve(_, _, .some), "invalid_code"): return .wrongCode
    case (.approve(let id, _, _), "access_denied"):
      let now = try? await transport.ask(Wire.getApprovalQuestion(projectId: project, id: id.rawValue))
      return now.map { $0.state != .known(.issued) } == true ? .confirmationOver : .notAllowed
    case (_, "access_denied"): return .notAllowed
    default: return .other(code: code)
    }
  }
}
