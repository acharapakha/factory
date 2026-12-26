import Foundation
import Security

/// Keeps the login of this device for one factory. The login never stands in a setting, an address or a log.
public protocol LoginStore: Sendable {
  /// Nil when there is none. It throws when that can't be said now, for example while the device is locked.
  func token() throws -> String?
  func keep(_ token: String) throws
  func forget() throws
}

/// The login in the Keychain of this device alone. It is readable only while the device is unlocked and is never copied
/// to another one. On a Mac this needs an app that is signed with a team.
public struct KeychainLogins: LoginStore {
  public struct Failure: Error, Sendable {
    public let status: OSStatus
  }
  private let service: String
  private let account: String

  /// `service` names the app, and `factory` the address that the login belongs to.
  public init(service: String, factory: URL) {
    self.service = service
    account = factory.absoluteString
  }

  private var item: [CFString: Any] {
    [
      kSecClass: kSecClassGenericPassword, kSecAttrService: service, kSecAttrAccount: account,
      kSecUseDataProtectionKeychain: true, kSecAttrSynchronizable: false,
    ]
  }
  public func token() throws -> String? {
    var found: CFTypeRef?
    let query = item.merging([kSecReturnData: true, kSecMatchLimit: kSecMatchLimitOne]) { $1 }
    let status = SecItemCopyMatching(query as CFDictionary, &found)
    if status == errSecItemNotFound { return nil }
    guard status == errSecSuccess, let data = found as? Data else { throw Failure(status: status) }
    return String(decoding: data, as: UTF8.self)
  }
  public func keep(_ token: String) throws {
    try forget()
    let new = item.merging([
      kSecValueData: Data(token.utf8), kSecAttrAccessible: kSecAttrAccessibleWhenUnlockedThisDeviceOnly,
    ]) { $1 }
    let status = SecItemAdd(new as CFDictionary, nil)
    if status != errSecSuccess { throw Failure(status: status) }
  }
  public func forget() throws {
    let status = SecItemDelete(item as CFDictionary)
    if status != errSecSuccess && status != errSecItemNotFound { throw Failure(status: status) }
  }
}
