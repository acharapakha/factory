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

private final class Gate: Sendable {
  let accepts = Mutex("made-up-1")
  let projects = Mutex(["proj-1"])
  func serve() async throws -> LocalServer {
    let versions = #"{"bootstrap":1,"families":[{"family":"public","majors":[1],"current":1,"deprecated":[]}]}"#
    return try await LocalServer(whole: true) { [self] question in
      func problem(_ code: String, _ status: Int) -> LocalServer.Answer {
        .init(status: status, type: "application/problem+json", body: Data(#"{"code":"\#(code)"}"#.utf8))
      }
      func answer(_ json: String) -> LocalServer.Answer { .init(body: Data(json.utf8)) }
      guard question.head.contains("Bearer \(accepts.withLock { $0 })\r\n") else { return problem("unauthenticated", 401) }
      if question.path == "/v1/capabilities" {
        let ids = projects.withLock { $0 }.map { "\"\($0)\"" }.joined(separator: ",")
        return answer(#"{"versions":\#(versions),"authorizedChoices":[\#(ids)],"operations":[]}"#)
      }
      let parts = question.path.split(separator: "/").map(String.init)
      if parts.last == "capabilities" {
        let id = parts[2]
        return answer(
          #"{"projectId":"\#(id)","name":"Name of \#(id)","versions":\#(versions),"operations":["SubmitIntake","GetCommand"],"channels":[]}"#)
      }
      return parts.contains("commands") ? problem("access_denied", 404) : LocalServer.Answer.none
    }
  }
}

@MainActor private struct Device {
  let logins: MemoryLogins
  let settings: UserDefaults
  let folder = URL.temporaryDirectory.appending(path: "session-\(UUID().uuidString)", directoryHint: .isDirectory)
  private let suite = "session-\(UUID().uuidString)"
  init(_ logins: MemoryLogins = MemoryLogins()) throws {
    self.logins = logins
    settings = try #require(UserDefaults(suiteName: suite))
  }
  func clear() { settings.removePersistentDomain(forName: suite) }
  /// Begins like an app that was just started, and stops when there is something to show.
  func start() async -> FactorySession {
    let session = FactorySession(logins: logins, settings: settings, folder: folder)
    let running = Task { await session.run(every: .milliseconds(10)) }
    defer { running.cancel() }
    for _ in 0..<500 {
      if case .opening = session.state { try? await Task.sleep(for: .milliseconds(10)) } else { break }
    }
    return session
  }
}
private func source(_ session: FactorySession) async -> HTTPSource? {
  if case .open(let source) = await session.state { source as? HTTPSource } else { nil }
}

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
  #expect(await source(session)?.takes(.start) == true && session.keepsLogin)
  let next = await device.start()
  let open = try #require(await source(next))

  await #expect(throws: AnswerLost.self) { try await open.send(FactoryCommand(.start("LIB-7"))) }
  #expect(await open.unsettled().count == 1)
  next.signOut()
  #expect(await open.unsettled().isEmpty)
  #expect(!FileManager.default.fileExists(atPath: device.folder.path()))
  #expect(device.logins.kept.withLock { $0.isEmpty })
  if case .signedOut(nil) = await device.start().state {} else { Issue.record("Still signed in") }
}

/// Why: whoever goes on without knowing about the last command could do the same thing twice.
@MainActor @Test func anUnsettledCommandStandsBeforeTheScreens() async throws {
  let gate = Gate()
  let server = try await gate.serve()
  let device = try Device()
  defer { device.clear() }
  let session = await device.start()
  await session.signIn(address: server.address.absoluteString, login: "made-up-1")
  let command = FactoryCommand(.start("LIB-7"))
  _ = try? await source(session)?.send(command)

  let next = await device.start()
  guard case .unsettled(command, .notKnown) = next.state else {
    Issue.record("\(next.state)")
    return
  }
  await next.giveUp()
  #expect(await source(next)?.unsettled().isEmpty == true)
  #expect(server.questions.filter { $0.head.hasPrefix("POST") }.count == 1)
}

@MainActor @Test func aRefusedLoginShowsTheFormAndKeepsWhatWasSent() async throws {
  let gate = Gate()
  let server = try await gate.serve()
  let device = try Device(MemoryLogins(refuses: true))
  defer { device.clear() }
  let session = await device.start()
  await session.signIn(address: server.address.absoluteString, login: "made-up-1")
  // It works until the app ends, and says that it doesn't last.
  let open = try #require(await source(session))
  #expect(!session.keepsLogin)
  _ = try? await open.send(FactoryCommand(.start("LIB-7")))
  gate.accepts.withLock { $0 = "made-up-2" }
  _ = try? await open.board()
  for _ in 0..<100 {
    if case .open = session.state { try await Task.sleep(for: .milliseconds(10)) }
  }
  if case .signedOut(.source(.signedOut)) = session.state {} else { Issue.record("\(session.state)") }
  await session.signIn(address: session.address, login: "made-up-2")
  if case .unsettled = session.state {} else { Issue.record("\(session.state)") }
}

@MainActor @Test func oneOfSeveralProjectsIsChosenOnce() async throws {
  let gate = Gate()
  gate.projects.withLock { $0 = ["proj-1", "proj-2"] }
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
  #expect(await source(session)?.project == "proj-2")
  #expect(await source(device.start())?.project == "proj-2")
}
