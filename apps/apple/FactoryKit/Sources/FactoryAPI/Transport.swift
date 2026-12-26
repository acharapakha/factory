import FactoryModel
import Foundation

/// Asks one factory over HTTP. It follows no redirect and keeps no cookie and no answer.
struct Transport: Sendable {
  let address: URL
  let logins: any LoginStore
  private let session: URLSession

  /// Nil for an address to which a login may not be sent: everything but HTTPS, except on this device itself.
  init?(address: URL, logins: any LoginStore) {
    guard let parts = URLComponents(url: address, resolvingAgainstBaseURL: true), let host = parts.host,
      parts.scheme == "https" || (parts.scheme == "http" && ["127.0.0.1", "localhost", "[::1]", "::1"].contains(host)),
      parts.user == nil, parts.password == nil, parts.query == nil, parts.fragment == nil
    else { return nil }
    self.address = address
    self.logins = logins
    let configuration = URLSessionConfiguration.ephemeral
    configuration.urlCache = nil
    configuration.httpCookieStorage = nil
    configuration.httpShouldSetCookies = false
    session = URLSession(configuration: configuration, delegate: NoRedirect(), delegateQueue: nil)
  }

  func ask<Answer>(_ read: Read<Answer>, by deadline: ContinuousClock.Instant = .now + .seconds(10))
    async throws(SourceProblem) -> Answer
  {
    let (data, response) = try await answer(to: request(read), by: deadline)
    let media = response.mimeType?.lowercased()
    guard response.statusCode == 200, media == "application/json" else {
      throw media == "application/problem+json" ? problem(data) : .noAnswer
    }
    do { return try Self.decoder.decode(Answer.self, from: data) } catch { throw .noAnswer }
  }

  private func request<Answer>(_ read: Read<Answer>) throws(SourceProblem) -> URLRequest {
    let base = address.absoluteString
    var parts = URLComponents(string: (base.hasSuffix("/") ? String(base.dropLast()) : base) + read.path)
    let query = read.query.compactMap { name, value in value.map { URLQueryItem(name: name, value: $0) } }
    if !query.isEmpty { parts?.queryItems = query }
    guard let url = parts?.url else { throw .noAnswer }
    let kept: String?
    do { kept = try logins.token(for: address) } catch { throw .loginUnavailable }
    // Nothing else can be a login, and a line end would begin another header.
    guard let token = kept, !token.isEmpty, token.utf8.allSatisfy({ (0x21...0x7e).contains($0) }) else {
      throw .signedOut
    }
    var request = URLRequest(url: url)
    request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
    request.setValue("application/json, application/problem+json", forHTTPHeaderField: "Accept")
    return request
  }

  private func answer(
    to request: URLRequest, by deadline: ContinuousClock.Instant
  ) async throws(SourceProblem) -> (Data, HTTPURLResponse) {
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
      if let response = response as? HTTPURLResponse { return (data, response) }
    } catch let error as URLError {
      switch error.code {
      case .notConnectedToInternet, .cannotConnectToHost, .cannotFindHost, .dnsLookupFailed, .networkConnectionLost,
        .dataNotAllowed, .internationalRoamingOff:
        throw .offline
      default: break
      }
    } catch {}
    throw .noAnswer
  }

  private struct Problem: Decodable { let code: String }
  private func problem(_ data: Data) -> SourceProblem {
    switch (try? Self.decoder.decode(Problem.self, from: data))?.code {
    case "unauthenticated": .signedOut
    case "access_denied": .gone
    case "client_too_old", "unsupported_version": .versionsDiffer
    default: .noAnswer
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
