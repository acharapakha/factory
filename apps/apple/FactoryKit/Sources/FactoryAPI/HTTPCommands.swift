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
    // Only a factory that gives the text of a ticket compares it at the start. An older one would take any.
    case .start: ["SubmitIntake", "GetTicket", "GetTicketQueue"]
    case .resume: ["ResumeWork", "GetWorkStatus"]
    case .cancel: ["CancelWork", "GetWorkStatus"]
    }
  }
  /// The form in which it is sent. The receipt names it.
  var schema: String {
    switch self {
    case .approve, .reject: "urn:factory:security:SubmitApprovalDecision:1"
    case .withdraw: "urn:factory:human-desk:WithdrawApproval:1"
    case .start: "urn:factory:intake:SubmitIntake:1"
    case .resume: "urn:factory:work:ResumeWork:1"
    case .cancel: "urn:factory:work:CancelWork:1"
    }
  }
}

extension HTTPSource {
  public func discardQuestion(for id: ApprovalID) async { confirmations[id] = nil }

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
    guard takes(.approve) else { throw .gone }
    confirmations[id] = nil
    let command = UUID()
    let begin = Wire.issueApprovalChallenge(
      projectId: project, id: id.rawValue, command: command, payload: .init(expectedDigest: digest.rawValue))
    switch await transport.send(begin) {
    case .receipt(let receipt):
      let input = Input(
        operationName: begin.operation, target: id.rawValue, preconditions: ["expectedRevision": nil], payload: begin.body.payload)
      guard let digest = input.digest, isSound(receipt, command, begin.operation, begin.body.schemaId, digest),
        receipt.disposition == .known(.applied) else { throw .noAnswer }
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
    let ready: Ready
    switch await prepared(command) {
    case .success(let made): ready = made
    case .failure(let refusal): return .refused(refusal.why)
    }
    // From here to the note nothing waits, so no other command can come in between.
    do {
      let notes = try saved.all()
      let own = notes.own.filter { $0.action.subject == command.action.subject }
      // The same one was sent already. Only its receipt can tell more.
      if own.contains(where: { $0.id == command.id }) { throw AnswerLost() }
      let same = notes.others.first {
        $0.command.action.subject == command.action.subject && $0.command.action.kind == command.action.kind
      }
      if let same {
        if await standing(same) == .stuck { onStuck(same.command) }
        return .refused(.earlierUnsettled)
      }
      if own.contains(where: { ended[$0.id] == nil }) { return .refused(.earlierUnsettled) }
      try saved.keep(command, input: ready.input)
    } catch let lost as AnswerLost {
      throw lost
    } catch {
      return .refused(.notSaved)
    }
    underWay.insert(command.id)
    defer { underWay.remove(command.id) }
    let answer: CommandAnswer
    switch await ready.go() {
    case .receipt(let receipt):
      guard let said = await self.answer(receipt, to: command, input: ready.input) else { throw AnswerLost() }
      answer = said
    case .refused(let code):
      // There will be no receipt. Keep the refusal even if the app leaves during the next read.
      try? saved.keep(command, input: ready.input, refusal: code)
      answer = .refused(await refusal(code, of: command.action))
    case .notSent(let problem):
      // Nothing was sent, so there is nothing to ask about later.
      _ = forget(command)
      return .refused(.notSent(problem))
    case .lost: throw AnswerLost()
    }
    if answer != .accepted { ended[command.id] = answer }
    return answer
  }

  /// A page, the desk and the session can ask at once. All of them get the answer to one question.
  public func outcome(of command: FactoryCommand) async throws(SourceProblem) -> CommandAnswer? {
    if let end = ended[command.id] { return end }
    if let lookup = lookups[command.id] { return try await lookup.answer.value.get() }
    let mine = UUID()
    let answer = Task { await result { () throws(SourceProblem) in try await self.look(for: command, as: mine) } }
    lookups[command.id] = (mine, answer)
    defer { if lookups[command.id]?.id == mine { lookups[command.id] = nil } }
    return try await answer.value.get()
  }
  /// Nil also when the note went while the factory was asked: the owner is done with this command, and nothing of it may
  /// come back.
  private func look(for command: FactoryCommand, as mine: UUID) async throws(SourceProblem) -> CommandAnswer? {
    guard let note = try saved?.details(of: command) else { return nil }
    if let code = note.refusal {
      let why = await refusal(code, of: command.action, restored: true)
      guard lookups[command.id]?.id == mine else { return nil }
      ended[command.id] = .refused(why)
      return .refused(why)
    }
    asked[command.id] = .now
    guard let receipt = try await receipt(of: command) else { return nil }
    let answer = await answer(receipt, to: command, input: note.input)
    guard lookups[command.id]?.id == mine else { return nil }
    guard let answer else { throw .noAnswer }
    if answer != .accepted { ended[command.id] = answer }
    return answer
  }
  private func receipt(of command: FactoryCommand) async throws(SourceProblem) -> Wire.CommandReceipt? {
    do throws(SourceProblem) {
      return try await transport.ask(Wire.getCommand(projectId: project, commandId: command.id.wire))
    } catch {
      if error == .gone { return nil }
      throw error
    }
  }

  /// One that is on its way is not among them: whoever sent it waits for the answer.
  public func unsettled() throws(SourceProblem) -> [FactoryCommand] {
    try noted().own.filter { !underWay.contains($0.id) }
  }
  public func forget(_ command: FactoryCommand) -> Bool {
    guard (try? saved?.remove(command)) != nil else { return false }
    asked[command.id] = nil
    ended[command.id] = nil
    lookups[command.id] = nil
    return true
  }

  /// Those that no screen has asked about for a while.
  func unattended() throws(SourceProblem) -> [FactoryCommand] {
    try unsettled().filter { command in asked[command.id].map { .now - $0 > every * 4 } ?? true }
  }
  /// What was noted with an earlier login belongs to this one, too, when the factory shows it a receipt for exactly
  /// what was sent. Nil when it doesn't.
  func claim(_ command: FactoryCommand, input: String) async throws(SourceProblem) -> CommandAnswer? {
    guard let receipt = try await receipt(of: command),
      let answer = await answer(receipt, to: command, input: input)
    else { return nil }
    // It was dropped while the factory was asked.
    let notes = try noted()
    guard notes.others.contains(where: { $0.command.id == command.id }) || notes.own.contains(where: { $0.id == command.id })
    else { return nil }
    do { try saved?.keep(command, input: input) } catch { throw .loginUnavailable }
    if answer != .accepted { ended[command.id] = answer }
    return answer
  }
  private enum Standing: Equatable {
    /// No receipt can come for this login: the factory was asked and has none, and the command left so long ago that it
    /// isn't on its way any more.
    case stuck
    /// It has a receipt, or can still get one.
    case known
    /// Nobody could be asked, which says nothing about it.
    case notAsked(SourceProblem)
  }
  private func standing(_ note: SavedCommands.Other) async -> Standing {
    guard note.at.addingTimeInterval((every * 12) / .seconds(1)) < .now else { return .known }
    do throws(SourceProblem) {
      return try await claim(note.command, input: note.input) == nil ? .stuck : .known
    } catch { return .notAsked(error) }
  }
  /// Drops the note of one command that is still stuck, and sends nothing. It throws, and the note stays, when nobody can
  /// say whether it still is.
  func release(_ command: FactoryCommand) async throws(SourceProblem) {
    guard let note = try noted().others.first(where: { $0.command.id == command.id }) else { return }
    switch await standing(note) {
    case .known: return
    case .notAsked(let problem): throw problem
    case .stuck: if !forget(command) { throw .loginUnavailable }
    }
  }
  func noted() throws(SourceProblem) -> SavedCommands.Found {
    do { return try saved?.all() ?? .init() } catch { throw .loginUnavailable }
  }

  // MARK: What is sent

  private struct NotReady: Error { let why: Refusal }
  private struct Ready {
    let input: String
    let go: @Sendable () async -> Transport.Sent
  }
  /// What the digest in a receipt is made of.
  private struct Input<Payload: Encodable>: Encodable {
    let operationName: String
    let target: String
    let preconditions: [String: String?]
    let payload: Payload

    var digest: String? {
      let encoder = JSONEncoder()
      encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
      return (try? encoder.encode(self)).map(HTTPSource.digest)
    }
  }

  private func prepared(_ command: FactoryCommand) async -> Result<Ready, NotReady> {
    /// `preconditions` and `stored` are what the factory makes of the request before it takes the digest.
    func ready<Payload>(
      _ write: Write<Payload>, on target: String, _ preconditions: [String: String?], stored: Payload? = nil,
      confirmed: Transport.Confirmed? = nil
    ) -> Result<Ready, NotReady> {
      let input = Input(
        operationName: write.operation, target: target, preconditions: preconditions,
        payload: stored ?? write.body.payload)
      guard let digest = input.digest else { return .failure(NotReady(why: .notSent(.noAnswer))) }
      return .success(
        Ready(input: digest) { [transport] in await transport.send(write, confirmed: confirmed) })
    }
    let noRevision = ["expectedRevision": String?.none]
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
        on: id.rawValue, noRevision,
        confirmed: .init(challenge: confirmation.challenge, proof: proof))
    case .reject(let id, let digest, let reason):
      return ready(
        Wire.submitApprovalDecision(
          projectId: project, id: id.rawValue, command: command.id,
          payload: .init(expectedDigest: digest.rawValue, decision: .known(.deny), note: reason)),
        on: id.rawValue, noRevision)
    case .withdraw(let id, let digest):
      return ready(
        Wire.withdrawApproval(
          projectId: project, id: id.rawValue, command: command.id, payload: .init(expectedDigest: digest.rawValue)),
        on: id.rawValue, noRevision)
    case .start(let ticket, let seen, let revision):
      // The factory compares the text. What only the queue knows, such as what the ticket waits for, is compared here.
      let now: TicketQueue
      do throws(SourceProblem) { now = try await queue(.now) } catch { return .failure(NotReady(why: .notSent(error))) }
      guard now.failure == nil, !now.isAsking, let answer = now.answer else {
        return .failure(NotReady(why: .notSent(.noAnswer)))
      }
      guard let seen, let revision, answer.tickets.first(where: { $0.key == ticket }) == seen else {
        return .failure(NotReady(why: .notAsShown))
      }
      return ready(
        Wire.submitIntake(
          projectId: project, command: command.id, expectedRevision: revision,
          payload: .init(ticketRef: ticket.rawValue, workType: nil)),
        on: ticket.rawValue, ["expectedRevision": revision])
    case .resume(let id, let seen), .cancel(let id, let seen, _):
      let work: Wire.WorkStatus
      do throws(SourceProblem) {
        work = try await transport.ask(Wire.getWorkStatus(projectId: project, id: id.rawValue))
      } catch {
        return .failure(NotReady(why: .notSent(error)))
      }
      guard work.projectId == project, work.itemId == id.rawValue, let now = ItemVersion(work) else {
        return .failure(NotReady(why: .notSent(.noAnswer)))
      }
      // The newer one is never taken instead: the owner hasn't seen it.
      guard now == seen else { return .failure(NotReady(why: .notAsShown)) }
      let revision = now.revision
      if case .cancel(_, _, let reason) = command.action {
        return ready(
          Wire.cancelWork(
            projectId: project, id: id.rawValue, command: command.id, expectedRevision: revision,
            payload: .init(target: .item, reason: reason)),
          on: id.rawValue, ["expectedRevision": revision].merging(reason.map { ["reason": $0] } ?? [:]) { $1 },
          stored: .init(target: .item, reason: nil))
      }
      let stopped = now.stoppedRuns
      guard stopped.count == 1 else {
        return .failure(NotReady(why: .other(code: stopped.isEmpty ? "no_stopped_run" : "several_stopped_runs")))
      }
      return ready(
        Wire.resumeWork(
          projectId: project, id: id.rawValue, command: command.id, expectedRevision: revision,
          payload: .init(target: .run(.init(runId: stopped[0])))),
        on: id.rawValue, ["expectedRevision": revision])
    }
  }

  // MARK: What comes back

  /// Whether a receipt is about this command and keeps the contract's rule: it holds a decline exactly when it is
  /// declined, names no result then, and names one when it is applied.
  private func isSound(
    _ receipt: Wire.CommandReceipt, _ command: UUID, _ operation: String, _ schema: String, _ input: String
  ) -> Bool {
    guard receipt.normalizedInputDigest == input, receipt.projectId == project, receipt.commandId == command.wire,
      receipt.operationName == operation, receipt.originalSchemaId == schema, receipt.actor.instanceId == receipt.instanceId,
      receipt.resultingRef.map({ $0.projectId == project }) ?? true
    else { return false }
    return switch receipt.disposition {
    case .known(.accepted): receipt.decline == nil
    case .known(.applied): receipt.decline == nil && receipt.resultingRef != nil
    case .known(.declined): receipt.decline != nil && receipt.resultingRef == nil
    case .other: false
    }
  }
  /// Nil for a receipt that settles nothing.
  private func answer(_ receipt: Wire.CommandReceipt, to command: FactoryCommand, input: String) async -> CommandAnswer? {
    guard isSound(receipt, command.id, command.action.kind.operations[0], command.action.kind.schema, input) else { return nil }
    switch receipt.disposition {
    case .known(.accepted): return .accepted
    case .known(.applied): return .done
    case .known(.declined):
      let reason: String? = if case .ref(let ref) = receipt.decline?.recovery { ref.recoveryRef } else { nil }
      return .refused(await refusal(receipt.decline?.code.word ?? "declined", reason, of: command.action))
    case .other: return nil
    }
  }

  /// The factory has one code for several things, so it is asked what is so now. `reason` says more than the code.
  private func refusal(_ code: String, _ reason: String? = nil, of action: FactoryCommand.Action, restored: Bool = false) async -> Refusal {
    switch (action, code) {
    case (.approve(let id, _, _), "stale_revision"), (.reject(let id, _, _), "stale_revision"):
      if restored { return .changed }
      let now = try? await transport.ask(Wire.getApproval(projectId: project, id: id.rawValue))
      return now.map { $0.state != .known(.pending) } == true ? .decidedElsewhere : .changed
    case (.approve(_, _, let proof), "invalid_request"), (.approve(_, _, let proof), "invalid_code"):
      return restored || proof != nil ? .wrongCode : .other(code: code)
    case (.approve(let id, _, _), "access_denied"):
      if restored { return .notAllowed }
      let now = try? await transport.ask(Wire.getApprovalQuestion(projectId: project, id: id.rawValue))
      return now.map { $0.state != .known(.issued) } == true ? .confirmationOver : .notAllowed
    case (.start, "stale_revision"), (.resume, "stale_revision"), (.cancel, "stale_revision"): return .notAsShown
    case (_, "access_denied"): return .notAllowed
    default: return .other(code: reason ?? code)
    }
  }
}
