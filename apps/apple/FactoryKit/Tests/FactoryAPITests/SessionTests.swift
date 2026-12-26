import FactoryModel
import Foundation
import Synchronization
import Testing

@testable import FactoryAPI

/// Keeps logins in memory. It can refuse to, like a Mac app without a team.
private final class MemoryLogins: LoginStore {
  struct Full: Error {}
  let kept = Mutex<[URL: String]>([:])
  let refuses: Bool
  init(refuses: Bool = false) { self.refuses = refuses }
  func token(for factory: URL) -> String? { kept.withLock { $0[factory] } }
  func keep(_ token: String, for factory: URL) throws {
    if refuses { throw Full() }
    kept.withLock { $0[factory] = token }
  }
  func forget(_ factory: URL) { kept.withLock { $0[factory] = nil } }
}

/// A factory that knows its logins and shows a receipt only to whoever sent the command.
private final class Gate: Sendable {
  struct World {
    var people = ["made-up-1": "alice"]
    var projects = ["proj-1"]
    /// Paths that get no answer for now.
    var holds: String?
    /// Who sent a command, and how far it is. Without that there is no receipt.
    var sent: [String: String] = [:]
    var disposition: String?
  }
  let world = Mutex(World())
  func set(_ change: (inout World) -> Void) { world.withLock { change(&$0) } }

  func serve() async throws -> LocalServer {
    let versions = #"{"bootstrap":1,"families":[{"family":"public","majors":[1],"current":1,"deprecated":[]}]}"#
    return try await LocalServer(whole: true) { [self] question in
      func problem(_ code: String, _ status: Int) -> LocalServer.Answer {
        .init(status: status, type: "application/problem+json", body: Data(#"{"code":"\#(code)"}"#.utf8))
      }
      func answer(_ json: String) -> LocalServer.Answer { .init(body: Data(json.utf8)) }
      while world.withLock({ $0.holds.map(question.path.contains) == true }) { Thread.sleep(forTimeInterval: 0.005) }
      let known = world.withLock { $0.people }.first { question.head.contains("Bearer \($0.key)\r\n") }
      guard let person = known?.value else { return problem("unauthenticated", 401) }
      if question.path == "/v1/capabilities" {
        let ids = world.withLock { $0.projects }.map { "\"\($0)\"" }.joined(separator: ",")
        return answer(#"{"versions":\#(versions),"authorizedChoices":[\#(ids)],"operations":[]}"#)
      }
      let parts = question.path.split(separator: "/").map(String.init)
      if parts.last == "capabilities" {
        let id = parts[2]
        return answer(
          #"{"projectId":"\#(id)","name":"Name of \#(id)","versions":\#(versions),"operations":["SubmitIntake","GetCommand"],"channels":[]}"#)
      }
      if let id = question.json?["commandId"] as? String { set { $0.sent[id] = person } }
      guard parts.contains("commands"), let id = parts.last else { return LocalServer.Answer.none }
      let world = world.withLock { $0 }
      guard world.sent[id] == person, let disposition = world.disposition,
        let receipt = try? example(
          "commands/CommandReceipt/applied",
          ["projectId": parts[2], "commandId": id, "operationName": "SubmitIntake", "disposition": disposition])
      else { return problem("access_denied", 404) }
      return .init(body: receipt)
    }
  }
}

/// One device with the app on it. The session's loop runs from the start of the app to its end, as in the app.
@MainActor private final class Device {
  let logins: MemoryLogins
  let settings: UserDefaults
  let folder = URL.temporaryDirectory.appending(path: "session-\(UUID().uuidString)", directoryHint: .isDirectory)
  private let suite = "session-\(UUID().uuidString)"
  private var running: [Task<Void, Never>] = []
  init(_ logins: MemoryLogins = MemoryLogins()) throws {
    self.logins = logins
    settings = try #require(UserDefaults(suiteName: suite))
  }
  func clear() {
    running.forEach { $0.cancel() }
    settings.removePersistentDomain(forName: suite)
  }
  /// The app with two windows, once there is something to show.
  func start() async -> FactorySession {
    running.forEach { $0.cancel() }
    let session = FactorySession(logins: logins, settings: settings, folder: folder, askEvery: .milliseconds(10))
    running = [Task { await session.run() }, Task { await session.run() }]
    await until { if case .opening = session.state { false } else { true } }
    return session
  }
  var notes: [URL] {
    let all = FileManager.default.enumerator(at: folder, includingPropertiesForKeys: nil)?.allObjects as? [URL] ?? []
    return all.filter { $0.pathExtension == "json" }
  }
}
@MainActor private func until(_ isSo: @MainActor () async -> Bool) async {
  for _ in 0..<500 {
    if await isSo() { return }
    try? await Task.sleep(for: .milliseconds(10))
  }
  Issue.record("It never came")
}
@MainActor private func source(_ session: FactorySession) -> HTTPSource? {
  if case .open(let source) = session.state { source as? HTTPSource } else { nil }
}
private let start = FactoryCommand.Action.start("LIB-7")

@MainActor @Test func aLoginIsPastedOnceAndEndsWithTheSignOut() async throws {
  let server = try await Gate().serve()
  let device = try Device()
  defer { device.clear() }
  let session = await device.start()
  guard case .signedOut(nil) = session.state else {
    Issue.record("\(session.state)")
    return
  }
  await session.signIn(address: "http://factory.example.com", login: "made-up-1")
  if case .signedOut(.address) = session.state {} else { Issue.record("\(session.state)") }
  await session.signIn(address: server.address.absoluteString, login: "two words")
  if case .signedOut(.login) = session.state {} else { Issue.record("\(session.state)") }
  // Why: a login that the factory refuses must not take the place of anything.
  await session.signIn(address: server.address.absoluteString, login: "wrong")
  if case .signedOut(.source(.signedOut)) = session.state {} else { Issue.record("\(session.state)") }
  #expect(device.logins.kept.withLock { $0.isEmpty })

  await session.signIn(address: " \(server.address.absoluteString)/ ", login: "made-up-1\n")
  #expect(source(session)?.takes(.start) == true && session.keepsLogin)
  let next = await device.start()
  let open = try #require(source(next))

  await #expect(throws: AnswerLost.self) { try await open.send(FactoryCommand(start)) }
  #expect(device.notes.count == 1)
  #expect(next.signOut())
  #expect(!FileManager.default.fileExists(atPath: device.folder.path()))
  #expect(device.logins.kept.withLock { $0.isEmpty })
  // Why: a screen that is still there must not go on with a login that the owner has ended.
  await #expect(throws: SourceProblem.signedOut) { try await open.board() }
  if case .signedOut(nil) = await device.start().state {} else { Issue.record("Still signed in") }
}

/// Why: a factory takes longer to answer than the loop waits, and a sign-in must not end because of that.
@MainActor @Test func theLoopLeavesASignInAlone() async throws {
  let gate = Gate()
  let server = try await gate.serve()
  let device = try Device()
  defer { device.clear() }
  let session = await device.start()
  gate.set { $0.holds = "capabilities" }
  async let signingIn: Void = session.signIn(address: server.address.absoluteString, login: "made-up-1")
  await until { !server.questions.isEmpty }
  try await Task.sleep(for: .milliseconds(100))
  if case .entering = session.state {} else { Issue.record("\(session.state)") }
  gate.set { $0.holds = nil }
  await signingIn
  #expect(source(session) != nil)
}

/// Why: whoever goes on without knowing about the last command could do the same thing twice.
@MainActor @Test func anUnsettledCommandStandsBeforeTheScreens() async throws {
  let gate = Gate()
  let server = try await gate.serve()
  let device = try Device()
  defer { device.clear() }
  let session = await device.start()
  await session.signIn(address: server.address.absoluteString, login: "made-up-1")
  let command = FactoryCommand(start)
  _ = try? await source(session)?.send(command)

  let next = await device.start()
  guard case .unsettled(command, .notKnown) = next.state else {
    Issue.record("\(next.state)")
    return
  }
  // The loop is just asking once more. What it brings then is no longer wanted.
  gate.set { $0.holds = "/commands/" }
  let before = server.questions.count
  await until { server.questions.count > before }
  #expect(await next.giveUp())
  gate.set { $0.holds = nil }
  for _ in 0..<30 {
    #expect(source(next) != nil)
    try await Task.sleep(for: .milliseconds(2))
  }
  #expect(device.notes.isEmpty)
  #expect(server.questions.filter { $0.head.hasPrefix("POST") }.count == 1)
}

/// Why: a refusal, or an end that came late, would otherwise be known to nobody.
@MainActor @Test func theEndOfACommandFromBeforeIsShownOnce() async throws {
  let gate = Gate()
  let server = try await gate.serve()
  let device = try Device()
  defer { device.clear() }
  let session = await device.start()
  await session.signIn(address: server.address.absoluteString, login: "made-up-1")
  let command = FactoryCommand(start)
  _ = try? await source(session)?.send(command)

  // Known to the factory, but not done yet: the screens can come, and no one of them asks about it.
  gate.set { $0.disposition = "accepted" }
  let next = await device.start()
  await until { source(next) != nil }
  #expect(next.ends.isEmpty)
  gate.set { $0.disposition = "applied" }
  await until { !next.ends.isEmpty }
  #expect(next.ends.map(\.command.id) == [command.id] && next.ends.map(\.answer) == [.done])
  // An app that ends before the owner has seen it shows it again.
  let again = await device.start()
  #expect(again.ends.map(\.command.id) == [command.id] && source(again) != nil)
  await again.seen()
  #expect(again.ends.isEmpty && device.notes.isEmpty)
  #expect(await device.start().ends.isEmpty)
}

/// Why: a different person must neither see nor drop what was sent, and the same one with a new login has to go on.
@MainActor @Test func whatWasSentBelongsToWhoSentIt() async throws {
  let gate = Gate()
  let server = try await gate.serve()
  let device = try Device(MemoryLogins(refuses: true))
  defer { device.clear() }
  let session = await device.start()
  await session.signIn(address: server.address.absoluteString, login: "made-up-1")
  // It works until the app ends, and says that it doesn't last.
  let open = try #require(source(session))
  #expect(!session.keepsLogin)
  _ = try? await open.send(FactoryCommand(start))
  gate.set { ($0.people, $0.disposition) = (["bobs": "bob", "made-up-2": "alice"], "applied") }
  _ = try? await open.board()
  await until { if case .signedOut(.source(.signedOut)) = session.state { true } else { false } }

  await session.signIn(address: session.address, login: "bobs")
  guard case .unclear(0, 1) = session.state else {
    Issue.record("\(session.state)")
    return
  }
  _ = await session.giveUp()
  #expect(try await source(session)?.unsettled() == [] && session.ends.isEmpty)
  #expect(device.notes.count == 1)

  #expect(session.address == server.address.absoluteString)
  await session.signIn(address: session.address, login: "made-up-2")
  #expect(source(session) != nil && session.ends.count == 1)
}

/// Why: a file that this app can't read may stand for something that was done.
@MainActor @Test func anUnreadableNoteIsShownAndKept() async throws {
  let server = try await Gate().serve()
  let device = try Device()
  defer { device.clear() }
  let session = await device.start()
  await session.signIn(address: server.address.absoluteString, login: "made-up-1")
  _ = try? await source(session)?.send(FactoryCommand(start))
  try Data("?".utf8).write(to: #require(device.notes.first))
  let next = await device.start()
  guard case .unclear(1, 0) = next.state else {
    Issue.record("\(next.state)")
    return
  }
  #expect(await next.giveUp())
  #expect(source(next) != nil && device.notes.count == 1)
}

@MainActor @Test func oneOfSeveralProjectsIsChosenOnce() async throws {
  let gate = Gate()
  gate.set { $0.projects = ["proj-1", "proj-2"] }
  let server = try await gate.serve()
  let device = try Device()
  defer { device.clear() }
  let session = await device.start()
  await session.signIn(address: server.address.absoluteString, login: "made-up-1")
  guard case .choosing(let projects) = session.state else {
    Issue.record("\(session.state)")
    return
  }
  #expect(projects.map(\.name) == ["Name of proj-1", "Name of proj-2"])
  await session.choose(projects[1])
  #expect(source(session)?.project == "proj-2")
  #expect(source(await device.start())?.project == "proj-2")
}

/// Why: what an old question brings must not undo what the owner has chosen since.
@MainActor @Test func aLateAnswerChangesNothing() async throws {
  let gate = Gate()
  gate.set { $0.projects = ["proj-1", "proj-2"] }
  let server = try await gate.serve()
  let device = try Device()
  defer { device.clear() }
  let session = await device.start()
  await session.signIn(address: server.address.absoluteString, login: "made-up-1")
  guard case .choosing(let projects) = session.state else {
    Issue.record("\(session.state)")
    return
  }
  // The first choice has a command to ask about, and the answer takes its time.
  await session.choose(projects[0])
  let old = try #require(source(session))
  _ = try? await old.send(FactoryCommand(start))
  device.settings.removeObject(forKey: "factoryProject")
  let next = await device.start()
  gate.set { $0.holds = "/commands/" }
  async let first: Void = next.choose(projects[0])
  await until { server.questions.last?.path.contains("/commands/") == true }
  await next.choose(projects[1])
  if case .entering = next.state {} else { Issue.record("\(next.state)") }

  // Another login takes over while the old one's question is on its way, and that is then refused.
  #expect(next.signOut())
  gate.set { $0.people = ["made-up-2": "alice"] }
  await next.signIn(address: server.address.absoluteString, login: "made-up-2")
  guard case .choosing = next.state else {
    Issue.record("\(next.state)")
    return
  }
  await next.choose(projects[1])
  gate.set { $0.holds = nil }
  await first
  _ = try? await old.board()
  try await Task.sleep(for: .milliseconds(50))
  #expect(source(next)?.project == "proj-2")
}
