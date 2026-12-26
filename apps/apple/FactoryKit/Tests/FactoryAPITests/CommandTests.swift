import FactoryModel
import Foundation
import Synchronization
import Testing

@testable import FactoryAPI

private let everything: Set<String> = Set(FactoryCommand.Kind.allCases.flatMap(\.operations) + ["GetCommand"])
private let digest = Digest("sha256:" + String(repeating: "ab", count: 32))
private let project = "/v1/projects/proj-1"

private struct TestLogin: LoginStore {
  var token = "made-up-login"
  func token(for _: URL) -> String? { token }
  func keep(_: String, for _: URL) {}
  func forget(_: URL) {}
}
/// A folder of this test alone.
private func folder() -> URL {
  URL.temporaryDirectory.appending(path: "commands-\(UUID().uuidString)", directoryHint: .isDirectory)
}
private func connect(_ address: URL, _ folder: URL, _ operations: Set<String> = everything, login: String = "made-up-login")
  throws -> HTTPSource
{
  let transport = try #require(Transport(address: address, logins: TestLogin(token: login)))
  return HTTPSource(
    transport, FactoryProject(id: "proj-1", name: "one", operations: operations), login: login, commandsIn: folder)
}
func example(_ path: String, _ change: [String: Any] = [:]) throws -> Data {
  let file = URL(filePath: #filePath).deletingLastPathComponent()
    .appending(path: "../../../../../packages/contracts/fixtures/valid/\(path).json").standardized
  let read = try JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? [String: Any]
  return try JSONSerialization.data(
    withJSONObject: #require(read?["value"] as? [String: Any]).merging(change) { $1 })
}
private func problem(_ code: String, _ status: Int) -> LocalServer.Answer {
  .init(status: status, type: "application/problem+json", body: Data(#"{"code":"\#(code)"}"#.utf8))
}

/// A factory that takes commands and gives receipts, and whose answers can be lost.
private final class Desk: Sendable {
  struct World {
    var receipts: [String: Data] = [:]
    var losesReplies = false
    var losesCommands = false
    /// What the folder held when a command came.
    var noted: [Int] = []
  }
  let world = Mutex(World())
  let folder = CommandTestsFolder()
  func serve() async throws -> LocalServer {
    let run: [String: Any] = ["runId": "run-1", "phase": "stopped"]
    let tasks: [String: Any] = [
      "variant": "known", "omitted": 0, "items": [["assignmentId": "asg-1", "state": "running", "run": run]],
    ]
    let work = try example("work/WorkStatus/waiting", ["itemId": "item-1", "revision": "rev-3", "tasks": tasks])
    return try await LocalServer(whole: true) { [self] question in
      if question.path == "\(project)/work/item-1" { return .init(body: work) }
      if question.path.hasPrefix("\(project)/commands/") {
        let id = String(question.path.split(separator: "/").last ?? "")
        return world.withLock { $0.receipts[id] }.map { .init(body: $0) } ?? problem("access_denied", 404)
      }
      guard let sent = question.json, let id = sent["commandId"] as? String, let schema = sent["schemaId"] as? String else {
        return nil
      }
      let receipt = try? example(
        "commands/CommandReceipt/applied",
        [
          "projectId": "proj-1", "commandId": id, "operationName": String(schema.split(separator: ":")[3]),
          "originalSchemaId": schema,
        ])
      return world.withLock { world in
        world.noted.append(folder.files.count)
        if world.losesCommands { return LocalServer.Answer.none }
        world.receipts[id] = receipt
        return world.losesReplies ? LocalServer.Answer.none : receipt.map { .init(status: 202, body: $0) }
      }
    }
  }
}
private struct CommandTestsFolder: Sendable {
  let url = folder()
  var files: [URL] {
    let all = FileManager.default.enumerator(at: url, includingPropertiesForKeys: nil)?.allObjects as? [URL] ?? []
    return all.filter { $0.pathExtension == "json" }
  }
}
extension LocalServer {
  fileprivate var commands: [Question] { questions.filter { $0.head.hasPrefix("POST ") } }
}

@Test func eachCommandIsSentAsTheContractSays() async throws {
  let desk = Desk()
  let server = try await desk.serve()
  let source = try connect(server.address, desk.folder.url)
  func sent(_ action: FactoryCommand.Action) async throws -> (path: String, body: NSDictionary) {
    let command = FactoryCommand(action)
    #expect(try await source.send(command) == .done)
    let last = try #require(server.commands.last)
    let body = try #require(last.json)
    #expect(body["commandId"] as? String == command.id.uuidString.lowercased())
    #expect(!last.head.contains("Factory-Step-Up"))
    // An answer stays noted until the owner has seen it.
    #expect(desk.folder.files.count == 1)
    #expect(await source.forget(command) && desk.folder.files.isEmpty)
    return (last.path, body)
  }
  let start = try await sent(.start("LIB-7"))
  #expect(start.path == "\(project)/intakes")
  #expect(start.body["payload"] as? NSDictionary == ["ticketRef": "LIB-7"])
  let reject = try await sent(.reject("appr-1", digest: digest, reason: "Not now"))
  #expect(reject.path == "\(project)/approvals/appr-1/responses")
  #expect(
    reject.body["payload"] as? NSDictionary
      == ["expectedDigest": digest.rawValue, "decision": "deny", "note": "Not now"])
  let withdraw = try await sent(.withdraw("appr-1", digest: digest))
  #expect(withdraw.path == "\(project)/approvals/appr-1/withdraw")
  #expect(withdraw.body["payload"] as? NSDictionary == ["expectedDigest": digest.rawValue])
  let cancel = try await sent(.cancel("item-1", reason: nil))
  #expect(cancel.path == "\(project)/work/item-1/commands/cancel")
  #expect(cancel.body["payload"] as? NSDictionary == ["target": ["variant": "item"]])
  #expect(cancel.body["expectedRevision"] as? String == "rev-3")
  let resume = try await sent(.resume("item-1"))
  #expect(resume.body["payload"] as? NSDictionary == ["target": ["variant": "run", "runId": "run-1"]])
  // Each was noted before it came.
  #expect(desk.world.withLock { $0.noted } == [1, 1, 1, 1, 1])
}

/// Why: an owner who presses again after a lost answer, or starts the app again, must not decide twice.
@MainActor @Test func aLostAnswerIsSettledAfterARestartAndNeverSentAgain() async throws {
  let desk = Desk()
  let server = try await desk.serve()
  desk.world.withLock { $0.losesReplies = true }
  let command = FactoryCommand(.cancel("item-1", reason: "Private words"))
  let first = try connect(server.address, desk.folder.url)
  await #expect(throws: AnswerLost.self) { try await first.send(command) }
  let file = try #require(desk.folder.files.first)
  #expect(try file.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup == true
    || desk.folder.url.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup == true)

  let second = try connect(server.address, desk.folder.url)
  #expect(try await second.send(FactoryCommand(.resume("item-1"))) == .refused(.earlierUnsettled))
  await #expect(throws: AnswerLost.self) { try await second.send(command) }
  let screen = CommandController(second, about: .item("item-1"))
  let other = CommandController(second, about: .item("item-2"))
  await other.ask()
  #expect(other.state == .ready)
  await screen.ask()
  guard case .done(let settled) = screen.state else {
    Issue.record("\(screen.state)")
    return
  }
  #expect(settled.id == command.id)
  // Until the owner has seen it, the app can end and show it again.
  #expect(server.commands.count == 1 && desk.folder.files.count == 1)
  screen.dismiss()
  await screen.ask()
  #expect(screen.state == .ready && desk.folder.files.isEmpty)
}

/// Why: a command that never arrived has no receipt, ever. The owner has to be able to go on.
@MainActor @Test func aCommandThatTheFactoryDoesNotKnowCanBeGivenUp() async throws {
  let desk = Desk()
  let server = try await desk.serve()
  desk.world.withLock { $0.losesCommands = true }
  let screen = CommandController(try connect(server.address, desk.folder.url), about: .ticket("LIB-7"))
  await screen.send(.start("LIB-7"))
  guard case .unresolved(_, .notKnown) = screen.state else {
    Issue.record("\(screen.state)")
    return
  }
  await screen.giveUp()
  #expect(screen.state == .ready && desk.folder.files.isEmpty)
  desk.world.withLock { $0.losesCommands = false }
  await screen.send(.start("LIB-7"))
  if case .done = screen.state {} else { Issue.record("\(screen.state)") }
  #expect(Set(server.commands.compactMap { $0.json?["commandId"] as? String }).count == 2)
}

/// Why: without its note, a lost answer would be forgotten at the next start.
@Test func nothingIsSentThatCanNotBeNoted() async throws {
  let desk = Desk()
  let server = try await desk.serve()
  try Data().write(to: URL(filePath: desk.folder.url.path().trimmingSuffix("/")))
  let source = try connect(server.address, desk.folder.url)
  #expect(try await source.send(FactoryCommand(.start("LIB-7"))) == .refused(.notSaved))
  #expect(server.commands.isEmpty)
}

@Test func onlyWhatTheFactoryOffersIsSent() async throws {
  let desk = Desk()
  let server = try await desk.serve()
  let source = try connect(server.address, desk.folder.url, ["SubmitIntake", "GetCommand", "CancelWork"])
  #expect(FactoryCommand.Kind.allCases.filter(source.takes) == [.start])
  // Why: a question takes the place of one that the owner is just answering elsewhere.
  await #expect(throws: SourceProblem.gone) { try await source.question(for: "appr-1", digest: digest) }
  #expect(try await source.send(FactoryCommand(.cancel("item-1", reason: nil))) == .refused(.notOffered))
  #expect(server.questions.isEmpty)
}

/// Why: only what never left can be forgotten without the owner.
@Test func whatWasSentStaysNotedAndTheRestDoesNot() async throws {
  func said(_ answer: LocalServer.Answer) async throws -> (CommandAnswer?, notes: Int) {
    let folder = CommandTestsFolder()
    let server = try await LocalServer { _ in answer }
    let source = try connect(server.address, folder.url)
    let said = try? await source.send(FactoryCommand(.start("LIB-7")))
    return (said, folder.files.count)
  }
  #expect(try await said(problem("access_denied", 404)) == (.refused(.notAllowed), 1))
  #expect(try await said(problem("unauthenticated", 401)) == (.refused(.notSent(.signedOut)), 0))
  #expect(try await said(problem("unroutable", 422)) == (.refused(.other(code: "unroutable")), 1))
  // Why: a factory that breaks in the middle may have done it.
  #expect(try await said(problem("turn_lost", 503)) == (nil, 1))
  #expect(try await said(.init(status: 500, type: "text/plain", body: Data())) == (nil, 1))
  let other = try example("commands/CommandReceipt/applied", ["projectId": "proj-1", "operationName": "SubmitIntake"])
  #expect(try await said(.init(status: 202, body: other)) == (nil, 1))
}

/// Why: a one-time code or the owner's own words in clear text would outlive their use.
@Test func aNoteHoldsNoSecretAndNoWords() throws {
  let folder = CommandTestsFolder()
  let saved = SavedCommands(in: folder.url, factory: URL(filePath: "/"), project: "p", login: "made-up-login")
  let sent: [FactoryCommand.Action] = [
    .approve("appr-1", digest: digest, code: "secret-code"), .reject("appr-2", digest: digest, reason: "Private words"),
    .withdraw("appr-3", digest: digest), .start("LIB-7"), .resume("item-1"), .cancel("item-2", reason: "Private words"),
  ]
  for action in sent { try saved.keep(FactoryCommand(action), input: "sha256:made-up") }
  let bytes = try folder.files.map { String(decoding: try Data(contentsOf: $0), as: UTF8.self) }
  #expect(bytes.count == 6)
  for text in bytes { #expect(!["secret-code", "Private words", "made-up-login"].contains(where: text.contains)) }
  // The rest is what the next start asks for.
  let found = try saved.all()
  #expect(
    found.own.map(\.action) == [
      .approve("appr-1", digest: digest, code: nil), .reject("appr-2", digest: digest, reason: ""),
      .withdraw("appr-3", digest: digest), .start("LIB-7"), .resume("item-1"), .cancel("item-2", reason: nil),
    ])
}

/// Why: whoever takes a note that can't be read for none does the same thing twice.
@MainActor @Test func aNoteThatCanNotBeReadIsNeverForgotten() async throws {
  let desk = Desk()
  let server = try await desk.serve()
  desk.world.withLock { $0.losesReplies = true }
  let source = try connect(server.address, desk.folder.url)
  _ = try? await source.send(FactoryCommand(.start("LIB-7")))
  let file = try #require(desk.folder.files.first)
  let folder = file.deletingLastPathComponent().path()
  try FileManager.default.setAttributes([.posixPermissions: 0], ofItemAtPath: folder)
  await #expect(throws: SourceProblem.loginUnavailable) { try await source.unsettled() }
  let screen = CommandController(source)
  await screen.ask()
  #expect(screen.problem == .loginUnavailable)
  try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: folder)
  await screen.ask()
  guard case .done(let done) = screen.state else {
    Issue.record("\(screen.state)")
    return
  }
  #expect(screen.problem == nil)
  #expect(await source.forget(done))

  _ = try? await source.send(FactoryCommand(.start("LIB-8")))
  let next = try #require(desk.folder.files.first)
  try Data("{}".utf8).write(to: next)
  #expect(try await source.noted().unreadable == 1)
  #expect(desk.folder.files == [next])
}

/// Why: without its note, nobody could ask what became of a command whose answer is still to come.
@MainActor @Test func aCommandOnItsWayCanNotBeGivenUp() async throws {
  let folder = CommandTestsFolder()
  let mayAnswer = Mutex(false)
  let slow = try await LocalServer(whole: true) { question in
    while question.head.hasPrefix("POST"), !mayAnswer.withLock({ $0 }) { Thread.sleep(forTimeInterval: 0.01) }
    return LocalServer.Answer.none
  }
  let screen = CommandController(try connect(slow.address, folder.url))
  async let sending: Void = screen.send(.start("LIB-7"))
  while folder.files.isEmpty { try await Task.sleep(for: .milliseconds(5)) }
  #expect(await !screen.giveUp())
  #expect(folder.files.count == 1)
  mayAnswer.withLock { $0 = true }
  await sending
  #expect(await screen.giveUp())
  #expect(folder.files.isEmpty)
}

/// Why: a command that has just left can still arrive, and its receipt with it.
@Test func aFreshNoteIsNotOfferedToBeDropped() async throws {
  let desk = Desk()
  let server = try await desk.serve()
  desk.world.withLock { $0.losesCommands = true }
  _ = try? await connect(server.address, desk.folder.url).send(FactoryCommand(.start("LIB-7")))
  let transport = try #require(Transport(address: server.address, logins: TestLogin(token: "next")))
  let offered = Mutex(false)
  let next = HTTPSource(
    transport, FactoryProject(id: "proj-1", name: "one", operations: everything), login: "next",
    commandsIn: desk.folder.url
  ) { _ in offered.withLock { $0 = true } }
  #expect(try await next.send(FactoryCommand(.start("LIB-7"))) == .refused(.earlierUnsettled))
  #expect(!offered.withLock { $0 })
}

/// Why: only this digest tells a receipt for one command from a receipt for another with the same ID. The values were
/// taken from the contract's own `digest`, over what the bindings of the factory give it.
@Test func aNoteHoldsTheDigestThatTheReceiptWillHave() async throws {
  let desk = Desk()
  let server = try await desk.serve()
  desk.world.withLock { $0.losesReplies = true }
  let source = try connect(server.address, desk.folder.url)
  let expected: [(FactoryCommand.Action, String)] = [
    (.reject("appr-1", digest: digest, reason: "No, \"später\"/\n"), "f918b86dad815e1e140fea73e032c039e1e896c26ba010e3ca0588a9c1cedc8e"),
    (.withdraw("appr-1", digest: digest), "86e445a716408eb9d86e5419f608b7cc46fe42a0db5416058fed1560e2e280ad"),
    (.start("LIB-7"), "0e39a0e358f4ccded8993e6a42a5327c503ad926ed8d7ae2438d8235fd741938"),
    (.resume("item-1"), "c42a6c451330dc0f674b487624094d37638c743e0e7053c138a973d6dab3ee0e"),
    (.cancel("item-1", reason: "Too late"), "088fe71d17fb094543a6a3aa8a22165106ef3a700ce4c58ba0c81d5b9f983cf4"),
    (.cancel("item-1", reason: nil), "76516b8f6bcbe5ba900ed39a0e5ae38447c768b75f4be6ee265007cef9c69b6e"),
  ]
  for (action, input) in expected {
    let command = FactoryCommand(action)
    _ = try? await source.send(command)
    let text = String(decoding: try Data(contentsOf: #require(desk.folder.files.first)), as: UTF8.self)
    #expect(text.contains(input), "\(action)")
    _ = await source.forget(command)
  }
}

/// Why: a receipt that contradicts itself says nothing for sure, and its note is all that is left of the command.
@Test func aReceiptThatBreaksTheRulesSettlesNothing() async throws {
  func settles(_ change: [String: any Sendable], without gone: String? = nil) async throws -> Bool {
    let folder = CommandTestsFolder()
    let server = try await LocalServer(whole: true) { question in
      guard let id = question.json?["commandId"] as? String,
        let whole = try? example(
          "commands/CommandReceipt/applied",
          ["projectId": "proj-1", "commandId": id, "operationName": "SubmitIntake", "originalSchemaId": "urn:factory:intake:SubmitIntake:1"]
            .merging(change) { $1 }),
        var receipt = try? JSONSerialization.jsonObject(with: whole) as? [String: Any]
      else { return nil }
      if let gone { receipt[gone] = nil }
      return (try? JSONSerialization.data(withJSONObject: receipt)).map { .init(status: 202, body: $0) }
    }
    let said = try? await connect(server.address, folder.url).send(FactoryCommand(.start("LIB-7")))
    #expect(folder.files.count == 1)
    return said != nil
  }
  let decline: [String: any Sendable] = ["code": "access_denied", "recovery": ["variant": "none"] as [String: String]]
  #expect(try await settles([:]))
  #expect(try await !settles([:], without: "resultingRef"))
  #expect(try await !settles(["decline": decline]))
  #expect(try await settles(["disposition": "declined", "decline": decline], without: "resultingRef"))
  #expect(try await !settles(["disposition": "declined", "decline": decline]))
  #expect(try await !settles(["disposition": "declined"], without: "resultingRef"))
  #expect(try await !settles(["originalSchemaId": "urn:factory:work:StopWork:1"]))
  #expect(try await !settles(["instanceId": "inst-2"]))
  let elsewhere = try example("commands/CommandReceipt/applied")
  let whole = try JSONSerialization.jsonObject(with: elsewhere) as? [String: any Sendable]
  let ref = try #require(whole?["resultingRef"] as? [String: any Sendable])
  #expect(try await !settles(["resultingRef": ref.merging(["projectId": "proj-2"]) { $1 }]))
}

extension String {
  fileprivate func trimmingSuffix(_ end: String) -> String { hasSuffix(end) ? String(dropLast(end.count)) : self }
}
