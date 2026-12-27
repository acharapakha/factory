import FactoryModel
import Foundation

/// Asks one factory over HTTP. It follows no redirect and keeps no cookie and no answer.
struct Transport: Sendable {
  let address: URL
  let logins: any LoginStore
  private let session: URLSession
  /// Called when the factory says that the login is not valid, or no longer.
  private let onRefusedLogin: @Sendable () -> Void

  /// Nil for an address to which a login may not be sent: everything but HTTPS, except on this device itself.
  init?(address: URL, logins: any LoginStore, onRefusedLogin: @escaping @Sendable () -> Void = {}) {
    guard let parts = URLComponents(url: address, resolvingAgainstBaseURL: true), let host = parts.host,
      parts.scheme == "https" || (parts.scheme == "http" && ["127.0.0.1", "localhost", "[::1]", "::1"].contains(host)),
      parts.user == nil, parts.password == nil, parts.query == nil, parts.fragment == nil
    else { return nil }
    self.address = address
    self.logins = logins
    self.onRefusedLogin = onRefusedLogin
    let configuration = URLSessionConfiguration.ephemeral
    configuration.urlCache = nil
    configuration.httpCookieStorage = nil
    configuration.httpShouldSetCookies = false
    session = URLSession(configuration: configuration, delegate: NoRedirect(), delegateQueue: nil)
  }

  func ask<Answer>(_ read: Read<Answer>, by deadline: ContinuousClock.Instant = .now + .seconds(10))
    async throws(SourceProblem) -> Answer
  {
    switch await exchange(try request(read.path, query: read.query), by: deadline) {
    case .answered(200, "application/json", let data):
      do { return try Self.decoder.decode(Answer.self, from: data) } catch { throw .noAnswer }
    case .answered(_, "application/problem+json", let data): throw code(data).flatMap(Self.problem) ?? .noAnswer
    case .answered, .nothing: throw .noAnswer
    case .notConnected, .cutOff: throw .offline
    }
  }

  /// The contract has it in no list of codes.
  static let scanTimeout = "scan_timeout"

  enum Sent: Sendable {
    case receipt(Wire.CommandReceipt)
    /// The factory did nothing, and says why.
    case refused(code: String)
    /// It surely never arrived, or was turned away unread.
    case notSent(SourceProblem)
    case lost
  }
  /// What the owner has confirmed an approval with. It goes into two headers and nowhere else.
  struct Confirmed: Sendable {
    let challenge: String
    let proof: String
  }
  func send<Payload>(_ write: Write<Payload>, confirmed: Confirmed? = nil) async -> Sent {
    var request: URLRequest
    do throws(SourceProblem) { request = try self.request(write.path) } catch { return .notSent(error) }
    guard let body = try? JSONEncoder().encode(write.body) else { return .notSent(.noAnswer) }
    request.httpMethod = "POST"
    request.httpBody = body
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    if let confirmed {
      request.setValue(confirmed.challenge, forHTTPHeaderField: "Factory-Challenge-Id")
      request.setValue(confirmed.proof, forHTTPHeaderField: "Factory-Step-Up")
    }
    switch await exchange(request, by: .now + .seconds(30)) {
    case .answered(202, "application/json", let data):
      return (try? Self.decoder.decode(Wire.CommandReceipt.self, from: data)).map(Sent.receipt) ?? .lost
    case .answered(let status, "application/problem+json", let data):
      guard let code = code(data) else { return .lost }
      // The login is checked before anything is read. Other failures of the factory itself say nothing about the command.
      if code == "login_unavailable" { return .notSent(.noAnswer) }
      // The scan comes before the command is noted or done, so there will be no receipt.
      if code == Self.scanTimeout { return .refused(code: code) }
      guard (400..<500).contains(status) else { return .lost }
      if let problem = Self.problem(code), problem != .gone { return .notSent(problem) }
      return .refused(code: code)
    case .answered, .nothing, .cutOff: return .lost
    case .notConnected: return .notSent(.offline)
    }
  }

  private func request(_ path: String, query: [(String, String?)] = []) throws(SourceProblem) -> URLRequest {
    let base = address.absoluteString
    var parts = URLComponents(string: (base.hasSuffix("/") ? String(base.dropLast()) : base) + path)
    let query = query.compactMap { name, value in value.map { URLQueryItem(name: name, value: $0) } }
    if !query.isEmpty { parts?.queryItems = query }
    guard let url = parts?.url else { throw .noAnswer }
    let kept: String?
    do { kept = try logins.token(for: address) } catch { throw .loginUnavailable }
    guard let token = kept, Self.canBeLogin(token) else { throw .signedOut }
    var request = URLRequest(url: url)
    request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
    request.setValue("application/json, application/problem+json", forHTTPHeaderField: "Accept")
    return request
  }
  /// Nothing else can be a login, and a line end would begin another header.
  static func canBeLogin(_ text: String) -> Bool {
    !text.isEmpty && text.utf8.allSatisfy { (0x21...0x7e).contains($0) }
  }

  private enum Exchange {
    case answered(Int, String?, Data)
    /// No connection was made.
    case notConnected
    /// There was one, and it ended without an answer.
    case cutOff
    case nothing
  }
  private func exchange(_ request: URLRequest, by deadline: ContinuousClock.Instant) async -> Exchange {
    // The session's own limit begins anew with each part of an answer, so it would not end one that only trickles in.
    let asking = Task { [session] in try await session.data(for: request) }
    let ending = Task {
      try await Task.sleep(until: deadline)
      asking.cancel()
    }
    defer { ending.cancel() }
    do {
      let (data, response) = try await withTaskCancellationHandler {
        try await asking.value
      } onCancel: {
        asking.cancel()
      }
      if let response = response as? HTTPURLResponse {
        return .answered(response.statusCode, response.mimeType?.lowercased(), data)
      }
    } catch let error as URLError {
      switch error.code {
      case .notConnectedToInternet, .cannotConnectToHost, .cannotFindHost, .dnsLookupFailed, .dataNotAllowed,
        .internationalRoamingOff:
        return .notConnected
      case .networkConnectionLost: return .cutOff
      default: break
      }
    } catch {}
    return .nothing
  }

  private struct Problem: Decodable { let code: String }
  private func code(_ data: Data) -> String? {
    let code = (try? Self.decoder.decode(Problem.self, from: data))?.code
    if code == "unauthenticated" { onRefusedLogin() }
    return code
  }
  private static func problem(_ code: String) -> SourceProblem? {
    switch code {
    case "unauthenticated": .signedOut
    case "access_denied": .gone
    case "client_too_old", "unsupported_version": .versionsDiffer
    default: nil
    }
  }

  static let decoder: JSONDecoder = {
    let decoder = JSONDecoder()
    decoder.dateDecodingStrategy = .custom { decoder in
      try Date.ISO8601FormatStyle(includingFractionalSeconds: true)
        .parse(decoder.singleValueContainer().decode(String.self))
    }
    return decoder
  }()
}

/// The login belongs to one address. Another one never gets it.
private final class NoRedirect: NSObject, URLSessionTaskDelegate {
  func urlSession(
    _: URLSession, task _: URLSessionTask, willPerformHTTPRedirection _: HTTPURLResponse, newRequest _: URLRequest
  ) async -> URLRequest? { nil }
}
