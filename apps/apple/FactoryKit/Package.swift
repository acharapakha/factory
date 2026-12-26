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
            name: "FactoryBoard",
            targets: ["FactoryBoard"]
        ),
    ],
    targets: [
        .target(
            name: "FactoryBoard",
            exclude: ["CHARTER.md"]
        ),
        .executableTarget(
            name: "FactoryBoardDemo",
            dependencies: ["FactoryBoard"]
        ),
        .testTarget(
            name: "FactoryBoardTests",
            dependencies: ["FactoryBoard"],
            resources: [
                .copy("Fixtures"),
            ]
        ),
    ],
    swiftLanguageModes: [.v6]
)
