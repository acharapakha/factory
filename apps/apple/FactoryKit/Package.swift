// swift-tools-version: 6.2

import PackageDescription

let package = Package(
    name: "FactoryKit",
    platforms: [
        .macOS(.v26),
        .iOS(.v26),
    ],
    products: [
        .library(
            name: "FactoryKit",
            targets: ["FactoryTheme"]
        ),
    ],
    targets: [
        .target(
            name: "FactoryTheme",
            swiftSettings: [
                .treatAllWarnings(as: .error),
            ]
        ),
        .testTarget(
            name: "FactoryThemeTests",
            dependencies: ["FactoryTheme"],
            swiftSettings: [
                .treatAllWarnings(as: .error),
            ]
        ),
    ],
    swiftLanguageModes: [.v6]
)
