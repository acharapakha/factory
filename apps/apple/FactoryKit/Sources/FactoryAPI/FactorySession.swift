import FactoryModel
import Foundation
import Observation
import Synchronization

/// Which factory this device is signed in to, from the start of the app to a source that the screens can use. A command
/// from before the last end of the app is settled first.
@MainActor @Observable
public final class FactorySession {
  public enum State: Sendable {
    case opening
    /// The owner has to give an address and a login.
    case signedOut(SignInProblem?)
    /// The login is there, but the factory can't be asked yet. It is tried again.
    case waiting(SourceProblem)
    case choosing([FactoryProject])
    /// Nobody can say what became of a command from before. The owner asks again or gives up on it.
    case unsettled(FactoryCommand, CommandState.Unresolved)
    case open(any FactorySource)
  }
  public enum SignInProblem: Hashable, Sendable {
    case address
    case login
    case source(SourceProblem)
  }

  public private(set) var state = State.opening
  /// False when this device can't keep the login, so that it is asked for again at the next start.
  public private(set) var keepsLogin = true
  /// The last sign-out could not remove everything. The device is still signed in.
  public private(set) var signOutFailed = false
  public var address: String { settings.string(forKey: Self.addressKey) ?? "" }

  @ObservationIgnored private let logins: HeldLogins
  @ObservationIgnored private let settings: UserDefaults
  @ObservationIgnored private let folder: URL
  @ObservationIgnored private var source: HTTPSource?
  @ObservationIgnored private var projects: [FactoryProject] = []
  /// Each step begun by the owner ends the ones before it, so that a late answer changes nothing.
  @ObservationIgnored private var turn = 0
  private static let (addressKey, projectKey) = ("factoryAddress", "factoryProject")

  /// `service` names the app in the Keychain.
  public convenience init(service: String) {
    self.init(logins: KeychainLogins(service: service), settings: .standard, folder: SavedCommands.folder)
  }
  init(logins: any LoginStore, settings: UserDefaults, folder: URL) {
    self.logins = HeldLogins(logins)
    self.settings = settings
    self.folder = folder
  }

  /// Opens what this device is signed in to and tries again while that can't be asked. A view starts it with `.task`.
  public func run(every pause: Duration = .seconds(5)) async {
    while !Task.isCancelled {
      switch state {
      case .opening, .waiting: await open()
      case .unsettled: await ask()
      case .signedOut, .choosing, .open: break
      }
      try? await Task.sleep(for: pause)
    }
  }

  /// Takes a login that was made for this device in the terminal. It is kept only when the factory knows it.
  public func signIn(address text: String, login: String) async {
    turn += 1
    let mine = turn
    let login = login.trimmingCharacters(in: .whitespacesAndNewlines)
    guard let address = Self.address(text), let transport = Transport(address: address, logins: OneLogin(login, address))
    else { return state = .signedOut(.address) }
    guard Transport.canBeLogin(login) else { return state = .signedOut(.login) }
    state = .opening
    do throws(SourceProblem) {
      let found = try await HTTPSource.discover(transport)
      guard turn == mine else { return }
      keepsLogin = logins.hold(login, for: address)
      settings.set(address.absoluteString, forKey: Self.addressKey)
      settings.removeObject(forKey: Self.projectKey)
      await enter(found)
    } catch {
      if turn == mine { state = .signedOut(.source(error)) }
    }
  }
  public func choose(_ project: FactoryProject) async {
    guard case .choosing = state else { return }
    settings.set(project.id, forKey: Self.projectKey)
    await enter([project])
  }

  /// Asks for the receipt of the command from before once more.
  public func ask() async {
    if case .unsettled = state { await settle() }
  }
  /// The owner looks at the present state and decides anew. This doesn't say that nothing was done.
  public func giveUp() async {
    guard case .unsettled(let command, _) = state, let source, await source.forget(command) else { return }
    await settle()
  }

  /// Removes the login and every saved command from this device. The login itself is ended in the terminal.
  public func signOut() {
    do {
      if let address = Self.address(address) { try logins.forget(address) }
      try SavedCommands.removeAll(in: folder)
    } catch {
      signOutFailed = true
      return
    }
    turn += 1
    signOutFailed = false
    settings.removeObject(forKey: Self.addressKey)
    settings.removeObject(forKey: Self.projectKey)
    (source, projects) = (nil, [])
    state = .signedOut(nil)
  }

  private func open() async {
    turn += 1
    let mine = turn
    guard let address = Self.address(address), let transport = transport(address) else { return state = .signedOut(nil) }
    do {
      if try logins.token(for: address) == nil { return state = .signedOut(nil) }
    } catch {
      return state = .waiting(.loginUnavailable)
    }
    do throws(SourceProblem) {
      let found = try await HTTPSource.discover(transport)
      if turn == mine { await enter(found) }
    } catch {
      if turn == mine { state = error == .signedOut ? .signedOut(.source(error)) : .waiting(error) }
    }
  }

  private func enter(_ found: [FactoryProject]) async {
    let last = settings.string(forKey: Self.projectKey)
    guard let project = found.first(where: { $0.id == last }) ?? (found.count == 1 ? found[0] : nil) else {
      return state = found.isEmpty ? .waiting(.gone) : .choosing(found)
    }
    guard let address = Self.address(address), let transport = transport(address) else { return state = .signedOut(nil) }
    source = HTTPSource(transport, project, commandsIn: folder)
    await settle()
  }
  /// The screens come only when each command from before has an end, is known to be under way, or was given up.
  private func settle() async {
    guard let source else { return }
    let mine = turn
    for command in await source.unsettled() {
      var why: CommandState.Unresolved?
      do throws(SourceProblem) {
        if try await source.outcome(of: command) == nil { why = .notKnown }
      } catch { why = .notAsked(error) }
      guard turn == mine else { return }
      if let why { return state = .unsettled(command, why) }
    }
    if turn == mine { state = .open(source) }
  }

  /// A login that has ended shows the form again. What was sent before stays noted: the next login can ask for it.
  private func transport(_ address: URL) -> Transport? {
    Transport(address: address, logins: logins) { [weak self] in
      Task { @MainActor in
        guard let self, self.source != nil else { return }
        self.turn += 1
        self.source = nil
        self.state = .signedOut(.source(.signedOut))
      }
    }
  }
  /// One way to write an address, for a login belongs to exactly one.
  static func address(_ text: String) -> URL? {
    let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
    guard var parts = URLComponents(string: text), let scheme = parts.scheme, let host = parts.host else { return nil }
    (parts.scheme, parts.host) = (scheme.lowercased(), host.lowercased())
    while parts.path.hasSuffix("/") { parts.path.removeLast() }
    return parts.url
  }
}

extension FactorySession.SignInProblem {
  public var text: String {
    switch self {
    case .address: "This is no address of a factory. It begins with https://, or with http://127.0.0.1 on this device."
    case .login: "This is no login. Copy the whole line that the terminal printed."
    case .source(let problem): problem.text
    }
  }
}

/// A login that was typed in and is not known to be right yet.
private struct OneLogin: LoginStore {
  private let login: String
  private let factory: URL
  init(_ login: String, _ factory: URL) { (self.login, self.factory) = (login, factory) }
  func token(for asked: URL) -> String? { asked == factory ? login : nil }
  func keep(_: String, for _: URL) {}
  func forget(_: URL) {}
}

/// Holds a login until the app ends when the device's own store doesn't take it, as in a Mac app without a signing team.
private final class HeldLogins: LoginStore {
  private let store: any LoginStore
  private let held = Mutex<[URL: String]>([:])
  init(_ store: any LoginStore) { self.store = store }

  func token(for factory: URL) throws -> String? {
    try held.withLock { $0[factory] } ?? store.token(for: factory)
  }
  /// Whether it is still there after the app has ended.
  func hold(_ token: String, for factory: URL) -> Bool {
    do {
      try store.keep(token, for: factory)
      held.withLock { $0[factory] = nil }
      return true
    } catch {
      held.withLock { $0[factory] = token }
      return false
    }
  }
  func keep(_ token: String, for factory: URL) { _ = hold(token, for: factory) }
  func forget(_ factory: URL) throws {
    try store.forget(factory)
    held.withLock { $0[factory] = nil }
  }
}
