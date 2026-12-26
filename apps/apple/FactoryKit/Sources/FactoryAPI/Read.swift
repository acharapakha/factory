import FactoryModel
import Foundation

/// A question to the factory and the form of its answer.
struct Read<Answer: Decodable & Sendable>: Sendable {
  let path: String
  let query: [(String, String?)]
}

/// A command to the factory. Its answer is a receipt.
struct Write<Payload: Encodable & Sendable>: Sendable {
  struct Body: Encodable, Sendable {
    let commandId: String
    let schemaId: String
    let expectedRevision: String?
    let payload: Payload
    init(_ command: UUID, _ schema: String, _ expectedRevision: String?, _ payload: Payload) {
      commandId = command.wire
      schemaId = schema
      self.expectedRevision = expectedRevision
      self.payload = payload
    }
  }
  let operation: String
  let path: String
  let body: Body
}
extension UUID {
  /// IDs are compared letter by letter, so there is one way to write them.
  var wire: String { uuidString.lowercased() }
}

/// One part of a path. An ID can hold signs that would end it.
func segment(_ text: String) -> String {
  text.addingPercentEncoding(withAllowedCharacters: .alphanumerics.intersection(.init(charactersIn: "\0"..."\u{7f}")).union(.init(charactersIn: "-._~"))) ?? ""
}

private struct AnyKey: CodingKey {
  let stringValue: String
  init(stringValue: String) { self.stringValue = stringValue }
  var intValue: Int? { nil }
  init?(intValue: Int) { nil }
}
extension Decoder {
  /// The word that says which form an answer has.
  func variant(_ key: String) throws -> String {
    try container(keyedBy: AnyKey.self).decode(String.self, forKey: AnyKey(stringValue: key))
  }
}
extension Encoder {
  func variant(_ key: String, _ value: String) throws {
    var container = container(keyedBy: AnyKey.self)
    try container.encode(value, forKey: AnyKey(stringValue: key))
  }
}
