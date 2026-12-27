// swift-tools-version: 6.2
// Only for the tests of the screens: the app itself is built by the Xcode project, which finds this file empty.
#if canImport(PackageDescription)
  import PackageDescription

  let package = Package(
    name: "FactoryMacScreens",
    platforms: [.macOS(.v26)],
    dependencies: [.package(path: "../FactoryKit")],
    targets: [
      .executableTarget(
        name: "FactoryMacScreens", dependencies: [.product(name: "FactoryKit", package: "FactoryKit")], path: ".",
        exclude: ["Tests", "Package.swift"],
        swiftSettings: [.defaultIsolation(MainActor.self)]),
      .testTarget(
        name: "FactoryMacTests",
        dependencies: ["FactoryMacScreens", .product(name: "FactoryKit", package: "FactoryKit")],
        path: "Tests",
        swiftSettings: [.defaultIsolation(MainActor.self), .define("SCREEN_TESTS")]),
    ],
    swiftLanguageModes: [.v6]
  )
#endif
