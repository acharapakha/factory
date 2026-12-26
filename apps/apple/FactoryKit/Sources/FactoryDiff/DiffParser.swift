import Foundation

/// Single byte-oriented unified diff parser producing an immutable `DiffDocument`.
public enum DiffParser {
    public static let binaryNoticeText = "Binary file — content is not shown."

    public static func parse(_ text: String) -> DiffDocument { var c = text; return c.withUTF8 { parse(bytes: $0) } }
    public static func parse(data: Data) -> DiffDocument { data.withUnsafeBytes { parse(bytes: $0.bindMemory(to: UInt8.self)) } }

    private enum Phase { case header, hunks, binaryPayload }
    private struct Span { let start, end, num: Int }

    private static func parse(bytes: UnsafeBufferPointer<UInt8>) -> DiffDocument {
        guard !bytes.isEmpty else { return .empty }
        var spans: [Span] = []; spans.reserveCapacity(max(16, bytes.count / 40))
        var p = 0, ln = 1
        while p < bytes.count {
            var e = p; while e < bytes.count && bytes[e] != 0x0A { e += 1 }
            spans.append(Span(start: p, end: e, num: ln)); p = e + 1; ln += 1
        }

        var files: [DiffFile] = [], warnings: [DiffParseWarning] = []
        var writtenOut = 0, binaryCount = 0, totalAdd = 0, totalDel = 0, totalCode = 0, maxNum = 1
        var widest = "", widestLen = 0

        var inFile = false, isGit = false, phase = Phase.header
        var oldPath: String?, newPath: String?, kind = DiffFileKind.modified, similarity: Int?
        var oldMode: String?, newMode: String?, isBinary = false, binaryNotice: String?
        var fileHunks: [DiffHunk] = [], fileAdd = 0, fileDel = 0

        var inHunk = false, hHeader = "", hOS = 0, hOC = 0, hNS = 0, hNC = 0
        var oLine = 0, nLine = 0, oRem = 0, nRem = 0, overflowWarned = false
        var hLines: [DiffLine] = []

        @inline(__always) func raw(_ s: Span) -> UnsafeBufferPointer<UInt8> { UnsafeBufferPointer(rebasing: bytes[s.start..<s.end]) }
        @inline(__always) func hdr(_ s: Span) -> UnsafeBufferPointer<UInt8> {
            UnsafeBufferPointer(rebasing: bytes[s.start..<(s.end > s.start && bytes[s.end - 1] == 0x0D ? s.end - 1 : s.end)])
        }
        func appendLine(_ kind: DiffLineKind, _ esc: EscapedText, oN: Int? = nil, nN: Int? = nil, unexpected: Bool = false, at num: Int) {
            if esc.wasWrittenOut { writtenOut += 1 }
            if esc.hadInvalidUTF8 { warnings.append(DiffParseWarning(lineNumber: num, reason: "Invalid UTF-8 byte sequence")) }
            let line = DiffLine(
                id: DiffLineID(fileIndex: files.count, hunkIndex: fileHunks.count, lineIndex: hLines.count),
                kind: kind, oldLineNumber: oN, newLineNumber: nN, text: esc.text, wasWrittenOut: esc.wasWrittenOut,
                hadInvalidUTF8: esc.hadInvalidUTF8, hasTrailingNewline: true, isUnexpected: unexpected,
                omittedScalarCount: UntrustedText.displaySlice(esc.text).omittedScalars
            )
            let rendered = line.renderedText
            if rendered.utf16.count > widestLen { widestLen = rendered.utf16.count; widest = rendered }
            hLines.append(line)
        }
        func addMeta(_ b: UnsafeBufferPointer<UInt8>, unexpected: Bool, at num: Int, warn: String? = nil) {
            if let warn { warnings.append(DiffParseWarning(lineNumber: num, reason: warn)) }
            if !inFile { inFile = true; isGit = false; phase = .hunks; kind = .unparsed }
            if !inHunk { inHunk = true; hHeader = "(unparsed content)"; hOS = 0; hOC = 0; hNS = 0; hNC = 0; oLine = 0; nLine = 0; oRem = 0; nRem = 0; overflowWarned = true }
            appendLine(.meta, UntrustedText.escape(b), unexpected: unexpected, at: num)
        }
        func finishHunk(at num: Int) {
            guard inHunk else { return }
            if oRem > 0 || nRem > 0 { warnings.append(DiffParseWarning(lineNumber: num, reason: "Hunk ended early: expected \(oRem) more old and \(nRem) more new line(s)")) }
            let lines = hLines; hLines = []
            fileHunks.append(DiffHunk(header: hHeader, oldStart: hOS, oldCount: hOC, newStart: hNS, newCount: hNC, lines: lines))
            inHunk = false
        }
        func finishFile(at num: Int) {
            guard inFile else { return }
            finishHunk(at: num)
            if !isBinary && fileHunks.isEmpty && oldMode == nil && newMode == nil && kind == .modified {
                warnings.append(DiffParseWarning(lineNumber: num, reason: "File header ended without hunks or metadata"))
            }
            if kind == .modified, let o = oldMode, let n = newMode, o != n, fileHunks.isEmpty { kind = .modeChanged }
            let displayPath: String = switch kind {
            case .renamed, .copied: if let o = oldPath, let n = newPath, o != n { "\(o) → \(n)" } else { newPath ?? oldPath ?? "(unnamed)" }
            case .deleted: oldPath ?? newPath ?? "(unnamed)"
            case .unparsed: newPath ?? oldPath ?? "(unparsed diff content)"
            case .added, .modified, .modeChanged: newPath ?? oldPath ?? "(unnamed)"
            }
            var rows: [DiffSectionRow] = []
            if isBinary { binaryCount += 1; rows.append(.notice(text: binaryNotice ?? binaryNoticeText, isWarning: true)) }
            else if fileHunks.isEmpty {
                let msg = switch kind {
                case .renamed: "File renamed without content changes"; case .copied: "File copied without content changes"
                case .modeChanged: "File mode changed without content changes"; case .added: "Empty file added"
                case .deleted: "Empty file deleted"; case .modified, .unparsed: "No textual hunks"
                }
                rows.append(.notice(text: msg, isWarning: false))
            } else {
                rows.reserveCapacity(fileHunks.reduce(0) { $0 + 1 + $1.lines.count })
                for (hi, h) in fileHunks.enumerated() { rows.append(.hunkHeader(hunkIndex: hi, text: h.header)); for l in h.lines { rows.append(.line(l)) } }
            }
            files.append(DiffFile(
                id: files.count, oldPath: oldPath, newPath: newPath, displayPath: displayPath, kind: kind,
                oldMode: oldMode, newMode: newMode, isBinary: isBinary, binaryNotice: binaryNotice,
                hunks: fileHunks, rows: rows, additions: fileAdd, deletions: fileDel
            ))
            totalAdd += fileAdd; totalDel += fileDel
            inFile = false; isGit = false; phase = .header; oldPath = nil; newPath = nil; kind = .modified
            similarity = nil; oldMode = nil; newMode = nil; isBinary = false; binaryNotice = nil; fileHunks = []; fileAdd = 0; fileDel = 0
        }
        func startFile(git: Bool, gitRest: UnsafeBufferPointer<UInt8>? = nil, at num: Int) {
            finishFile(at: num); inFile = true; isGit = git; phase = .header
            if let gitRest { (oldPath, newPath) = parseDiffGitPaths(gitRest) }
        }
        func openHunk(_ h: UnsafeBufferPointer<UInt8>, _ r: UnsafeBufferPointer<UInt8>, at num: Int) {
            switch parseHunkHeader(h) {
            case .valid(let x):
                finishHunk(at: num); phase = .hunks; inHunk = true
                let esc = UntrustedText.escape(h)
                if esc.wasWrittenOut { writtenOut += 1 }
                if esc.hadInvalidUTF8 { warnings.append(DiffParseWarning(lineNumber: num, reason: "Invalid UTF-8 byte sequence")) }
                hHeader = esc.text; hOS = x.os; hOC = x.oc; hNS = x.ns; hNC = x.nc
                oLine = x.os; nLine = x.ns; oRem = x.oc; nRem = x.nc; overflowWarned = false
                hLines.reserveCapacity(min(x.oc + x.nc, 65_536)); maxNum = max(maxNum, x.oe, x.ne)
            case .overflow: addMeta(r, unexpected: true, at: num, warn: "Hunk header line range overflows")
            case .invalid: addMeta(r, unexpected: true, at: num, warn: "Malformed hunk header")
            }
        }

        var i = 0
        while i < spans.count {
            let s = spans[i], r = raw(s), h = hdr(s), num = s.num
            if startsWith(h, "diff --git ") { startFile(git: true, gitRest: drop(h, 11), at: num); i += 1; continue }
            if inFile && phase == .binaryPayload { i += 1; continue }

            if inFile && phase == .hunks {
                if startsWith(h, "@@ ") { openHunk(h, r, at: num); i += 1; continue }
                if !isGit && startsWith(h, "--- ") && i + 1 < spans.count && startsWith(hdr(spans[i + 1]), "+++ ") {
                    if (oRem == 0 && nRem == 0) || (i + 2 < spans.count && startsWith(hdr(spans[i + 2]), "@@ ")) { startFile(git: false, at: num); continue }
                }
                if startsWith(h, "\\ ") {
                    if let last = hLines.indices.reversed().first(where: { hLines[$0].kind != .meta }) {
                        let p = hLines[last]
                        hLines[last] = DiffLine(id: p.id, kind: p.kind, oldLineNumber: p.oldLineNumber, newLineNumber: p.newLineNumber, text: p.text, wasWrittenOut: p.wasWrittenOut, hadInvalidUTF8: p.hadInvalidUTF8, hasTrailingNewline: false, isUnexpected: p.isUnexpected, omittedScalarCount: p.omittedScalarCount)
                    }
                    addMeta(drop(h, 2), unexpected: false, at: num); i += 1; continue
                }
                if oRem == 0 && nRem == 0 && (startsWith(h, "+++ ") || startsWith(h, "--- ") || startsWith(h, "Binary files ") || equals(h, "GIT binary patch") || startsWith(h, "rename ") || startsWith(h, "copy ")) {
                    addMeta(r, unexpected: true, at: num, warn: "Unexpected file metadata after hunk start"); i += 1; continue
                }
                if let first = r.first, first == 0x2B || first == 0x2D || first == 0x20 {
                    let lk: DiffLineKind = first == 0x2B ? .added : (first == 0x2D ? .removed : .context)
                    var oN: Int?, nN: Int?, unexpected = false
                    if lk != .added { if lk == .removed { fileDel += 1 }; if oRem > 0 { oN = oLine; oLine = oLine.addingReportingOverflow(1).partialValue; oRem -= 1 } else { unexpected = true } }
                    if lk != .removed { if lk == .added { fileAdd += 1 }; if nRem > 0 { nN = nLine; nLine = nLine.addingReportingOverflow(1).partialValue; nRem -= 1 } else { unexpected = true } }
                    if unexpected && !overflowWarned { overflowWarned = true; warnings.append(DiffParseWarning(lineNumber: num, reason: "Hunk contains lines beyond its declared header count")) }
                    if let oN { maxNum = max(maxNum, oN) }; if let nN { maxNum = max(maxNum, nN) }
                    appendLine(lk, UntrustedText.escape(UnsafeBufferPointer(rebasing: r.dropFirst(1))), oN: oN, nN: nN, unexpected: unexpected, at: num)
                    totalCode += 1; i += 1; continue
                }
                if r.isEmpty {
                    if oRem > 0 && nRem > 0 {
                        appendLine(.context, EscapedText(text: "", wasWrittenOut: false), oN: oLine, nN: nLine, at: num)
                        oLine = oLine.addingReportingOverflow(1).partialValue; nLine = nLine.addingReportingOverflow(1).partialValue
                        oRem -= 1; nRem -= 1; totalCode += 1
                    }
                    i += 1; continue
                }
                addMeta(r, unexpected: true, at: num, warn: "Unexpected line inside hunk"); i += 1; continue
            }

            if startsWith(h, "--- ") {
                if !inFile { startFile(git: false, at: num) }
                let path = parseHeaderPath(drop(h, 4), strip: "a/")
                if path == "/dev/null" { kind = .added; oldPath = nil } else { oldPath = path }
                i += 1; continue
            }
            if startsWith(h, "+++ ") {
                if !inFile { startFile(git: false, at: num) }
                let path = parseHeaderPath(drop(h, 4), strip: "b/")
                if path == "/dev/null" { kind = .deleted; newPath = nil } else { newPath = path }
                i += 1; continue
            }
            if startsWith(h, "@@ ") {
                if !inFile { startFile(git: false, at: num); warnings.append(DiffParseWarning(lineNumber: num, reason: "Hunk started without file header")) }
                openHunk(h, r, at: num); i += 1; continue
            }
            if inFile {
                if startsWith(h, "old mode ") { oldMode = UntrustedText.escape(drop(h, 9)).text; i += 1; continue }
                if startsWith(h, "new mode ") { newMode = UntrustedText.escape(drop(h, 9)).text; i += 1; continue }
                if startsWith(h, "new file mode ") { kind = .added; newMode = UntrustedText.escape(drop(h, 14)).text; i += 1; continue }
                if startsWith(h, "deleted file mode ") { kind = .deleted; oldMode = UntrustedText.escape(drop(h, 18)).text; i += 1; continue }
                if startsWith(h, "similarity index ") { similarity = parseInt(drop(h, 17), from: 0)?.0; i += 1; continue }
                if startsWith(h, "rename from ") { oldPath = unquotePath(drop(h, 12)); kind = .renamed(similarity: similarity); i += 1; continue }
                if startsWith(h, "rename to ") { newPath = unquotePath(drop(h, 10)); kind = .renamed(similarity: similarity); i += 1; continue }
                if startsWith(h, "copy from ") { oldPath = unquotePath(drop(h, 10)); kind = .copied(similarity: similarity); i += 1; continue }
                if startsWith(h, "copy to ") { newPath = unquotePath(drop(h, 8)); kind = .copied(similarity: similarity); i += 1; continue }
                if startsWith(h, "Binary files ") { isBinary = true; binaryNotice = binaryNoticeText; i += 1; continue }
                if equals(h, "GIT binary patch") { isBinary = true; binaryNotice = binaryNoticeText; phase = .binaryPayload; i += 1; continue }
                if startsWith(h, "index ") || startsWith(h, "dissimilarity index ") { i += 1; continue }
            }
            if r.isEmpty { i += 1; continue }
            addMeta(r, unexpected: true, at: num, warn: "Unrecognized diff content"); i += 1
        }

        finishFile(at: max(1, spans.count))
        return DiffDocument(
            id: UUID(), files: files, parseWarnings: warnings, writtenOutLineCount: writtenOut, binaryFileCount: binaryCount,
            totalAdditions: totalAdd, totalDeletions: totalDel, totalCodeLineCount: totalCode,
            maxLineNumberDigits: max(1, String(maxNum).count), widestTextSample: widest
        )
    }

    private enum HunkHeaderResult { case valid((os: Int, oc: Int, ns: Int, nc: Int, oe: Int, ne: Int)), overflow, invalid }

    private static func parseHunkHeader(_ line: UnsafeBufferPointer<UInt8>) -> HunkHeaderResult {
        guard line.count >= 10, line[0] == 0x40, line[1] == 0x40, line[2] == 0x20, line[3] == 0x2D,
              let (os, oc, a1) = parseRange(line, from: 4), a1 + 1 < line.count, line[a1] == 0x20, line[a1 + 1] == 0x2B,
              let (ns, nc, a2) = parseRange(line, from: a1 + 2), a2 + 2 < line.count,
              line[a2] == 0x20, line[a2 + 1] == 0x40, line[a2 + 2] == 0x40 else { return .invalid }
        let (oe, oOv) = os.addingReportingOverflow(oc), (ne, nOv) = ns.addingReportingOverflow(nc)
        return (oOv || nOv) ? .overflow : .valid((os, oc, ns, nc, oe, ne))
    }

    private static func parseRange(_ b: UnsafeBufferPointer<UInt8>, from s: Int) -> (Int, Int, Int)? {
        guard let (start, after) = parseInt(b, from: s) else { return nil }
        if after < b.count, b[after] == 0x2C { guard let (c, e) = parseInt(b, from: after + 1) else { return nil }; return (start, c, e) }
        return (start, 1, after)
    }

    private static func parseInt(_ b: UnsafeBufferPointer<UInt8>, from s: Int) -> (Int, Int)? {
        var i = s, v = 0
        while i < b.count, b[i] >= 0x30, b[i] <= 0x39 {
            let (m, mo) = v.multipliedReportingOverflow(by: 10), (a, ao) = m.addingReportingOverflow(Int(b[i] - 0x30))
            if mo || ao { return nil }
            v = a; i += 1
        }
        return i > s ? (v, i) : nil
    }

    private static func parseDiffGitPaths(_ rest: UnsafeBufferPointer<UInt8>) -> (String?, String?) {
        if rest.first == 0x22, let (first, after) = readToken(rest, from: 0) {
            var j = after; while j < rest.count && rest[j] == 0x20 { j += 1 }
            return (stripPrefix(first, "a/"), (j < rest.count ? readToken(rest, from: j)?.0 : nil).map { stripPrefix($0, "b/") })
        }
        let mid = (rest.count - 1) / 2
        if rest.count >= 5 && (rest.count - 1) % 2 == 0 && rest[mid] == 0x20 {
            let l = UnsafeBufferPointer(rebasing: rest[0..<mid]), r = UnsafeBufferPointer(rebasing: rest[(mid + 1)..<rest.count])
            if startsWith(l, "a/"), startsWith(r, "b/"), drop(l, 2).elementsEqual(drop(r, 2)) {
                let p = UntrustedText.escape(drop(l, 2)).text; return (p, p)
            }
        }
        if let sp = rest.firstIndex(of: 0x20) {
            return (stripPrefix(unquotePath(UnsafeBufferPointer(rebasing: rest[0..<sp])), "a/"),
                    stripPrefix(unquotePath(UnsafeBufferPointer(rebasing: rest[(sp + 1)..<rest.count])), "b/"))
        }
        return (unquotePath(rest), nil)
    }

    private static func readToken(_ b: UnsafeBufferPointer<UInt8>, from s: Int) -> (String, Int)? {
        guard s < b.count else { return nil }
        var i = s + (b[s] == 0x22 ? 1 : 0)
        if b[s] == 0x22 {
            while i < b.count { if b[i] == 0x5C { i += 2 } else if b[i] == 0x22 { return (unquotePath(UnsafeBufferPointer(rebasing: b[s...i])), i + 1) } else { i += 1 } }
            return (unquotePath(UnsafeBufferPointer(rebasing: b[s..<b.count])), b.count)
        }
        while i < b.count && b[i] != 0x20 { i += 1 }
        return (unquotePath(UnsafeBufferPointer(rebasing: b[s..<i])), i)
    }

    private static func parseHeaderPath(_ raw: UnsafeBufferPointer<UInt8>, strip: String) -> String {
        let token = raw.first == 0x22 ? (readToken(raw, from: 0)?.0 ?? unquotePath(raw))
            : UntrustedText.escape(UnsafeBufferPointer(rebasing: raw[0..<(raw.firstIndex(of: 0x09) ?? raw.count)])).text
        return token == "/dev/null" ? "/dev/null" : stripPrefix(token, strip)
    }

    private static func unquotePath(_ b: UnsafeBufferPointer<UInt8>) -> String {
        guard b.count >= 2, b.first == 0x22, b.last == 0x22 else { return UntrustedText.escape(b).text }
        var out: [UInt8] = []; out.reserveCapacity(b.count)
        var i = 1; let end = b.count - 1
        while i < end {
            if b[i] == 0x5C, i + 1 < end {
                let n = b[i + 1]
                switch n {
                case 0x22, 0x5C: out.append(n); i += 2
                case 0x6E: out.append(0x0A); i += 2
                case 0x72: out.append(0x0D); i += 2
                case 0x74: out.append(0x09); i += 2
                case 0x30...0x37:
                    var v: UInt32 = 0, c = 0, j = i + 1
                    while j < end && c < 3 && b[j] >= 0x30 && b[j] <= 0x37 { v = v * 8 + UInt32(b[j] - 0x30); j += 1; c += 1 }
                    out.append(UInt8(truncatingIfNeeded: v)); i = j
                default: out.append(n); i += 2
                }
            } else { out.append(b[i]); i += 1 }
        }
        return UntrustedText.escape(out[...]).text
    }

    private static func stripPrefix(_ s: String, _ p: String) -> String { s.hasPrefix(p) ? String(s.dropFirst(p.count)) : s }
    @inline(__always) private static func startsWith(_ b: UnsafeBufferPointer<UInt8>, _ p: StaticString) -> Bool {
        let len = p.utf8CodeUnitCount; guard b.count >= len else { return false }
        let ptr = p.utf8Start; for i in 0..<len where b[i] != ptr[i] { return false }; return true
    }
    @inline(__always) private static func equals(_ b: UnsafeBufferPointer<UInt8>, _ l: StaticString) -> Bool { b.count == l.utf8CodeUnitCount && startsWith(b, l) }
    @inline(__always) private static func drop(_ b: UnsafeBufferPointer<UInt8>, _ n: Int) -> UnsafeBufferPointer<UInt8> { UnsafeBufferPointer(rebasing: b.dropFirst(min(n, b.count))) }
}
