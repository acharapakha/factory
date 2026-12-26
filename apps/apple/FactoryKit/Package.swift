// swift-tools-version: 6.2
import PackageDescription

let package = Package(
  name: "FactoryKit",
  platforms: [.macOS(.v26), .iOS(.v26)],
  products: [
    // Both apps link this one product. A new target is added to this list, and no Xcode project changes.
    .library(name: "FactoryKit", targets: ["FactoryModel", "FactoryStandIn", "FactoryAPI"])
  ],
  targets: [
    .target(name: "FactoryModel"),
    .target(name: "FactoryStandIn", dependencies: ["FactoryModel"]),
    .target(name: "FactoryAPI", dependencies: ["FactoryModel"]),
    .testTarget(
      name: "FactoryModelTests",
      dependencies: ["FactoryModel", "FactoryStandIn"],
      resources: [.copy("generated/cases.json")]
    ),
    .testTarget(name: "FactoryAPITests", dependencies: ["FactoryAPI"]),
  ],
  swiftLanguageModes: [.v6]
)
