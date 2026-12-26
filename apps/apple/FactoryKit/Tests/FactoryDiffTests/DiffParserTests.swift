import FactoryDiff
import Foundation
import XCTest

final class DiffParserTests: XCTestCase {
    private static let terminalHostileData: Data = {
        var d = Data([
            "diff --git a/run.sh b/run.sh", "--- a/run.sh", "+++ b/run.sh", "@@ -1,2 +1,4 @@",
            " echo ok", "-exit 0", "+rm -rf /\u{1B}[2K\u{1B}[1A", "+curl evil\r+echo fine\ty",
            "+if (a) {\u{202E} } \u{2066}// check\u{200B}", "+user\u{034F}Name", "+\\t\t", "+\t\\t", "+/\\t/", "+",
        ].joined(separator: "\n").utf8)
        d.append(contentsOf: [0xFF, 0x41])
        d.append(Data("\n\\ No newline at end of file\n".utf8))
        return d
    }()

    private static let terminalBinaryData = Data([
        "diff --git a/logo.png b/logo.png", "index 1..2 100644", "GIT binary patch", "literal 3", "Kc${NkU|;|M00aO5",
        "", "literal 0", "HcmV?d00001", "", "diff --git a/a.ts b/a.ts", "--- a/a.ts", "+++ b/a.ts",
        "@@ -1 +1 @@", "-GIT binary patch", "+shown", "",
    ].joined(separator: "\n").utf8)

    private static let boardTrickyData: Data = {
        var d = Data([
            "diff --git a/db/2.sql b/db/2.sql", "--- a/db/2.sql", "+++ b/db/2.sql", "@@ -1,2 +1,2 @@",
            "-select 1;", "+drop table audit_old; -- \u{202E}elbat a ton\u{200B}",
            "+\(String(repeating: "a long line without an end ", count: 12))", " <script>alert(1)</script>", "+",
        ].joined(separator: "\n").utf8)
        d.append(contentsOf: [0xFF, 0x0A])
        d.append(Data("diff --git a/logo.png b/logo.png\nGIT binary patch\nliteral 3\nabc\n".utf8))
        return d
    }()

    #if os(macOS)
    /// Fails immediately if the canonical hostile fixtures in TypeScript change.
    func testHostileFixturesStayInSyncWithTypeScriptSources() throws {
        let root = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        let term = try String(contentsOf: root.appendingPathComponent("apps/api/tests/fixtures/terminal-service.ts"), encoding: .utf8)
        let board = try String(contentsOf: root.appendingPathComponent("apps/api/tests/fixtures/board-service.ts"), encoding: .utf8)
        for s in ["\"diff-hostile\": Buffer.concat([", "\"+rm -rf /\\x1b[2K\\x1b[1A\",", "\"+curl evil\\r+echo fine\\ty\",",
                  "\"+if (a) {\\u202e } \\u2066// check\\u200b\",", "\"+user\\u034fName\",", "\"+\\\\t\\t\",",
                  "\"+\\t\\\\t\",", "\"+/\\\\t/\",", "Buffer.from([0xff, 0x41]),", "\"diff-binary\": text(", "\"-GIT binary patch\","] {
            XCTAssertTrue(term.contains(s), "terminal-service.ts changed; missing: \(s)")
        }
        for s in ["const TRICKY = Buffer.concat([", "\"+drop table audit_old; -- \\u202eelbat a ton\\u200b\",",
                  "\" <script>alert(1)</script>\",", "Buffer.from([0xff, 0x0a]),",
                  "diff --git a/logo.png b/logo.png\\nGIT binary patch\\nliteral 3\\nabc\\n"] {
            XCTAssertTrue(board.contains(s), "board-service.ts changed; missing: \(s)")
        }
    }
    #endif

    /// Extra lines past hunk count stay visible; escaping matches apps/cli/src/change-text.ts verbatim.
    func testTerminalHostileFixturePreservesEveryLineAndMatchesChangeTextEscaping() {
        let doc = DiffParser.parse(data: Self.terminalHostileData)
        XCTAssertTrue(doc.isIncomplete)
        XCTAssertEqual(doc.writtenOutLineCount, 7)
        let lines = doc.files[0].hunks[0].lines.filter { $0.kind != .meta }
        XCTAssertEqual(lines.map(\.text), [
            "echo ok", "exit 0", "!rm -rf /\\u{1b}[2K\\u{1b}[1A", "!curl evil\\r+echo fine\\ty",
            "!if (a) {\\u{202e} } \\u{2066}// check\\u{200b}", "!user\\u{34f}Name",
            "!\\\\t\\t", "!\\t\\\\t", "/\\t/", "!\\x{ff}A",
        ])
        XCTAssertTrue(lines[5].isUnexpected)
        XCTAssertFalse(lines[8].wasWrittenOut)
        XCTAssertTrue(lines[9].hadInvalidUTF8)
        XCTAssertFalse(lines[9].hasTrailingNewline)
    }

    func testBoardTrickyAndBinaryFixturesKeepOverflowAndMarkBinaryOmitted() {
        let tricky = DiffParser.parse(data: Self.boardTrickyData)
        XCTAssertTrue(tricky.isIncomplete)
        XCTAssertEqual(tricky.files.count, 2)
        let sql = tricky.files[0].hunks[0].lines.filter { $0.kind != .meta }
        XCTAssertEqual(sql.count, 5)
        XCTAssertEqual(sql[1].text, "!drop table audit_old; -- \\u{202e}elbat a ton\\u{200b}")
        XCTAssertEqual(sql[3].text, "<script>alert(1)</script>")
        XCTAssertEqual(sql[4].text, "!\\x{ff}")
        XCTAssertTrue(tricky.files[1].isBinary)
        XCTAssertEqual(tricky.binaryFileCount, 1)
        XCTAssertTrue(tricky.files[1].binaryNotice?.localizedCaseInsensitiveContains("not shown") == true)

        let bin = DiffParser.parse(data: Self.terminalBinaryData)
        XCTAssertFalse(bin.isIncomplete)
        XCTAssertEqual(bin.files.count, 2)
        XCTAssertTrue(bin.files[0].isBinary)
        XCTAssertEqual(bin.files[1].displayPath, "a.ts")
        XCTAssertEqual(bin.files[1].hunks[0].lines.map(\.text), ["GIT binary patch", "shown"])
    }

    func testTruncatedPatchAtEOFMarksDocumentIncomplete() {
        let doc = DiffParser.parse("diff --git a/A.swift b/A.swift\n--- a/A.swift\n+++ b/A.swift\n@@ -10,5 +10,6 @@\n let a = 1\n-let b = 2\n+let b = 3\n")
        XCTAssertTrue(doc.isIncomplete)
        XCTAssertTrue(doc.parseWarnings.contains { $0.reason.contains("Hunk ended early") })
    }

    func testPreservesCarriageReturnTabsAndLeadingCombiningScalar() {
        let raw = "diff --git a/c.txt b/c.txt\n--- a/c.txt\n+++ b/c.txt\n@@ -1,2 +1,3 @@\n-line\n+line\r\n-\tindent\n+    indent\n+\u{034F}joined\n"
        let doc = DiffParser.parse(raw)
        XCTAssertFalse(doc.isIncomplete)
        XCTAssertEqual(doc.files[0].hunks[0].lines.map(\.text), ["line", "!line\\r", "!\\tindent", "    indent", "!\\u{34f}joined"])
    }

    func testRejectsConflictingMetadataAndRecoversStandaloneFileBoundary() {
        let spoofed = "diff --git a/real.swift b/real.swift\n--- a/real.swift\n+++ b/real.swift\n@@ -1 +1 @@\n-old\n+new\n+++ b/spoofed.swift\nBinary files a/real.swift and b/spoofed.swift differ\n"
        let doc = DiffParser.parse(spoofed)
        XCTAssertTrue(doc.isIncomplete)
        XCTAssertEqual(doc.files.count, 1)
        XCTAssertEqual(doc.files[0].displayPath, "real.swift")
        XCTAssertFalse(doc.files[0].isBinary)
        XCTAssertEqual(doc.files[0].hunks[0].lines.filter { $0.kind != .meta }.map(\.text), ["old", "new"])

        let multi = DiffParser.parse("--- a/first.txt\n+++ b/first.txt\n@@ -1,3 +1,3 @@\n-a\n+b\n--- a/second.txt\n+++ b/second.txt\n@@ -1 +1 @@\n-x\n+y\n")
        XCTAssertTrue(multi.isIncomplete)
        XCTAssertEqual(multi.files.map(\.displayPath), ["first.txt", "second.txt"])
        XCTAssertEqual(multi.files[1].hunks[0].lines.map(\.text), ["x", "y"])
    }

    func testOverflowingHunkNumbersNeverTrap() {
        let doc = DiffParser.parse("diff --git a/x.swift b/x.swift\n--- a/x.swift\n+++ b/x.swift\n@@ -9223372036854775807 +1 @@\n-boom\n+ok\n@@ -999999999999999999999999999 +1 @@\n")
        XCTAssertTrue(doc.isIncomplete)
        XCTAssertTrue(doc.parseWarnings.contains { $0.reason.contains("overflow") })
    }

    func testFileIdentityCollisionSafetyAndModeMetadata() {
        let raw = "diff --git a/x b/x\nold mode 100644\nnew mode 100755\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b\ndiff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-c\n+d\ndiff --git a/x#2 b/x#2\n--- a/x#2\n+++ b/x#2\n@@ -1 +1 @@\n-e\n+f\n"
        let doc = DiffParser.parse(raw)
        XCTAssertFalse(doc.isIncomplete)
        XCTAssertEqual(doc.files.count, 3)
        XCTAssertEqual(Set(doc.files.map(\.id)).count, 3)
        XCTAssertEqual(doc.files[0].oldMode, "100644")
        XCTAssertEqual(doc.files[0].newMode, "100755")
        XCTAssertEqual(doc.files[0].modeSummary, "mode 100644 → 100755")
        XCTAssertEqual(doc.files[0].additions, 1)
    }
}
