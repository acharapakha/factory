// swift-tools-version: 6.2
import PackageDescription

let package = Package(
  name: "FactoryKit",
  platforms: [.macOS(.v26), .iOS(.v26)],
  products: [
    // Both apps link this one product. A new target is added to this list, and no Xcode project changes.
    .library(
      name: "FactoryKit",
      targets: ["FactoryModel", "FactoryStandIn", "FactoryAPI", "FactoryEntry", "FactoryTheme", "FactoryDiff", "FactoryBoard"]
    )
  ],
  targets: [
    .target(name: "FactoryModel", dependencies: ["FactoryDiff"]),
    .target(name: "FactoryStandIn", dependencies: ["FactoryModel"]),
    .target(name: "FactoryAPI", dependencies: ["FactoryModel"]),
    .target(name: "FactoryEntry", dependencies: ["FactoryAPI", "FactoryModel", "FactoryTheme"]),
    .target(name: "FactoryTheme", swiftSettings: [.treatAllWarnings(as: .error)]),
    .target(
      name: "FactoryDiff", dependencies: ["FactoryTheme"], exclude: ["CHARTER.md"],
      swiftSettings: [.treatAllWarnings(as: .error)]),
    .target(
      name: "FactoryBoard",
      dependencies: ["FactoryModel", "FactoryTheme"],
      exclude: ["CHARTER.md"],
      swiftSettings: [.treatAllWarnings(as: .error)]
    ),
    .testTarget(
      name: "FactoryModelTests",
      dependencies: ["FactoryModel", "FactoryStandIn"],
      resources: [.copy("generated/cases.json")]
    ),
    .testTarget(name: "FactoryAPITests", dependencies: ["FactoryAPI", "FactoryEntry"]),
    .testTarget(name: "FactoryThemeTests", dependencies: ["FactoryTheme"]),
    .testTarget(name: "FactoryDiffTests", dependencies: ["FactoryDiff"]),
    .testTarget(
      name: "FactoryBoardTests",
      dependencies: ["FactoryBoard", "FactoryModel", "FactoryTheme", "FactoryAPI", "FactoryStandIn"],
      resources: [.copy("Fixtures")],
      swiftSettings: [.define("RELEASE_BUILD", .when(configuration: .release))]
    ),
  ],
  swiftLanguageModes: [.v6]
)
