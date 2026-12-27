import Foundation
import Network
import Synchronization

/// A small HTTP server on this machine, for one test. It answers each path with a text and keeps what it was asked.
final class LocalServer: Sendable {
  struct Answer: Sendable {
    var status = 200
    var type = "application/json"
    var location: String?
    var body: Data
    /// The connection ends without a word.
    static let none = Answer(status: 0, body: Data())
  }
  struct Question: Sendable {
    let target: String
    let head: String
    var body = Data()
    var path: String { String(target.split(separator: "?").first ?? "") }
    var json: NSDictionary? { try? JSONSerialization.jsonObject(with: body) as? NSDictionary }
  }
  let address: URL
  private let listener: NWListener
  private final class Asked: Sendable { let all = Mutex<[Question]>([]) }
  private let asked = Asked()

  var questions: [Question] { asked.all.withLock { $0 } }

  convenience init(_ answer: @escaping @Sendable (String) -> Answer?) async throws {
    try await self.init(whole: true) { answer($0.path) }
  }
  init(whole _: Bool, _ answer: @escaping @Sendable (Question) -> Answer?) async throws {
    let parameters = NWParameters.tcp
    parameters.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: .any)
    let listener = try NWListener(using: parameters)
    self.listener = listener
    let (ports, port) = AsyncStream.makeStream(of: UInt16.self)
    listener.stateUpdateHandler = { state in
      switch state {
      case .ready: port.yield(listener.port?.rawValue ?? 0)
      case .failed, .cancelled: port.finish()
      default: break
      }
    }
    listener.newConnectionHandler = { [asked] connection in
      connection.start(queue: .global())
      Self.receive(connection) { question in
        asked.all.withLock { $0.append(question) }
        let answer = answer(question) ?? Answer(status: 503, type: "text/plain", body: Data())
        if answer.status == 0 { return connection.cancel() }
        let location = answer.location.map { "Location: \($0)\r\n" } ?? ""
        let start =
          "HTTP/1.1 \(answer.status) Answer\r\nContent-Type: \(answer.type)\r\n\(location)Content-Length: \(answer.body.count)\r\nConnection: close\r\n\r\n"
        connection.send(
          content: Data(start.utf8) + answer.body, completion: .contentProcessed { _ in connection.cancel() })
      }
    }
    listener.start(queue: .global())
    var found: UInt16 = 0
    for await each in ports {
      found = each
      break
    }
    address = URL(string: "http://127.0.0.1:\(found)")!
  }
  /// The head and the body can come in several parts.
  private static func receive(
    _ connection: NWConnection, _ before: Data = Data(), then: @escaping @Sendable (Question) -> Void
  ) {
    connection.receive(minimumIncompleteLength: 1, maximumLength: 65_536) { data, _, isOver, _ in
      let all = before + (data ?? Data())
      if let end = all.firstRange(of: Data("\r\n\r\n".utf8)) {
        let head = String(decoding: all[..<end.lowerBound], as: UTF8.self) + "\r\n"
        let length = head.split(separator: "\r\n").first { $0.lowercased().hasPrefix("content-length:") }
          .flatMap { Int($0.split(separator: " ").last ?? "") } ?? 0
        let body = Data(all[end.upperBound...])
        if body.count >= length {
          let target = head.split(separator: " ").dropFirst().first.map(String.init) ?? ""
          return then(Question(target: target, head: head, body: body))
        }
      }
      if isOver || data == nil { connection.cancel() } else { receive(connection, all, then: then) }
    }
  }
  deinit { listener.cancel() }
  func stop() { listener.cancel() }
}
