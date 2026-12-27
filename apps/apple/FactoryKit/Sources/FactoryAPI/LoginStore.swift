import Foundation
import Security

/// Keeps a login of this device for each factory. It is asked with the address that the login is about to be sent to, so
/// one factory never gets the login of another. A login never stands in a setting, an address or a log.
public protocol LoginStore: Sendable {
  /// Nil when there is none. It throws when that can't be said now, for example while the device is locked.
  func token(for factory: URL) throws -> String?
  func keep(_ token: String, for factory: URL) throws
  func forget(_ factory: URL) throws
}

/// The logins in the Keychain of this device alone. They are readable only while the device is unlocked and are never
/// copied to another one. On a Mac this needs an app that is signed with a team.
public struct KeychainLogins: LoginStore {
  public struct Failure: Error, Sendable {
    public let status: OSStatus
  }
  /// The calls to the Keychain, so that a test can take its place.
  struct Calls: Sendable {
    var read: @Sendable (CFDictionary, UnsafeMutablePointer<CFTypeRef?>?) -> OSStatus = SecItemCopyMatching
    var add: @Sendable (CFDictionary, UnsafeMutablePointer<CFTypeRef?>?) -> OSStatus = SecItemAdd
    var update: @Sendable (CFDictionary, CFDictionary) -> OSStatus = SecItemUpdate
    var delete: @Sendable (CFDictionary) -> OSStatus = SecItemDelete
  }
  private let service: String
  private let calls: Calls

  /// `service` names the app. Without a team there is no such Keychain, so nothing is ever in it.
  public init(service: String) { self.init(service: service, calls: Calls()) }
  init(service: String, calls: Calls) {
    self.service = service
    self.calls = calls
  }

  private func item(_ factory: URL) -> [CFString: Any] {
    [
      kSecClass: kSecClassGenericPassword, kSecAttrService: service, kSecAttrAccount: factory.absoluteString,
      kSecUseDataProtectionKeychain: true, kSecAttrSynchronizable: false,
    ]
  }
  public func token(for factory: URL) throws -> String? {
    var found: CFTypeRef?
    let query = item(factory).merging([kSecReturnData: true, kSecMatchLimit: kSecMatchLimitOne]) { $1 }
    let status = calls.read(query as CFDictionary, &found)
    if status == errSecItemNotFound || status == errSecMissingEntitlement { return nil }
    guard status == errSecSuccess, let data = found as? Data else { throw Failure(status: status) }
    return String(decoding: data, as: UTF8.self)
  }
  /// Replaces the old login in one step, so that a failure leaves it as it was.
  public func keep(_ token: String, for factory: URL) throws {
    let new: [CFString: Any] = [
      kSecValueData: Data(token.utf8), kSecAttrAccessible: kSecAttrAccessibleWhenUnlockedThisDeviceOnly,
    ]
    var status = calls.update(item(factory) as CFDictionary, new as CFDictionary)
    if status == errSecItemNotFound { status = calls.add(item(factory).merging(new) { $1 } as CFDictionary, nil) }
    if status != errSecSuccess { throw Failure(status: status) }
  }
  public func forget(_ factory: URL) throws {
    let status = calls.delete(item(factory) as CFDictionary)
    if ![errSecSuccess, errSecItemNotFound, errSecMissingEntitlement].contains(status) { throw Failure(status: status) }
  }
}
