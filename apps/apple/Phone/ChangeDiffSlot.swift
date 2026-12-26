import FactoryModel
import FactoryTheme
import SwiftUI

enum DiffLinePresentation {
  static func make(_ line: Change.Line) -> (kind: FactoryDiffLine.Kind, content: String) {
    if line.text.hasPrefix("!") { return (.notice, String(line.text.dropFirst())) }
    return switch line.kind {
    case .added: (.added, line.text.hasPrefix("+") ? String(line.text.dropFirst()) : line.text)
    case .removed: (.removed, line.text.hasPrefix("-") ? String(line.text.dropFirst()) : line.text)
    case .hunk, .header: (.hunk, line.text)
    case .context: (.context, line.text.hasPrefix(" ") ? String(line.text.dropFirst()) : line.text)
    }
  }
}

/// Stand-in for `FactoryDiff`. Replace this view's body when the native diff view joins.
struct ChangeDiffSlot: View {
  @Environment(\.factoryTheme) private var theme
  let change: ChangeAnswer
  let appearance: FactoryAppearance
  @State private var selectedFile: Change.File?
  private static let inlineLimit = 200

  var body: some View {
    switch change {
    case .none:
      Text("No single file change is attached to this request.").factoryFont(.detail).foregroundStyle(theme.textSecondary)
    case .unreadable:
      FactoryBanner(
        tone: .danger, title: "The change could not be read",
        message: "Approve is unavailable because the stored change cannot be read. You can still reject this request.")
    case .differs:
      FactoryBanner(
        tone: .danger, title: "Change does not match this request",
        message: "What the factory sent differs from the request digest. Nothing is shown and it cannot be approved.")
    case .shown(let diff):
      VStack(alignment: .leading, spacing: FactorySpacing.md) {
        Text(
          "\(diff.files.count) file\(diff.files.count == 1 ? "" : "s") · +\(diff.added) −\(diff.removed) · \(diff.lines.count) lines · \(diff.commit.prefix(12))"
        ).factoryFont(.caption).foregroundStyle(theme.textSecondary)
        if diff.writtenOut > 0 {
          FactoryBanner(
            tone: .attention, title: "Hidden characters written out",
            message: "\(diff.writtenOut) line(s) contain control, direction, or non-UTF-8 bytes marked with !.")
        }
        let inline = diff.lines.count <= Self.inlineLimit
        if !inline { Text("Tap a file to read all of its lines.").factoryFont(.detail).foregroundStyle(theme.textSecondary) }
        ForEach(diff.files) { file in
          if inline { fileCard(file, diff: diff, inline: true) }
          else { Button { selectedFile = file } label: { fileCard(file, diff: diff, inline: false) }.buttonStyle(.plain) }
        }
      }
      .sheet(item: $selectedFile) { file in
        FactoryThemeRoot(appearance: appearance) {
          NavigationStack {
            List(file.lines, id: \.self) { index in
              let row = DiffLinePresentation.make(diff.lines[index])
              FactoryDiffLine(kind: row.kind, content: row.content)
                .listRowInsets(EdgeInsets()).listRowSeparator(.hidden).listRowBackground(theme.surface)
            }
            .listStyle(.plain).scrollContentBackground(.hidden).background(theme.background.ignoresSafeArea())
            .navigationTitle(file.path).navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Done") { selectedFile = nil } } }
          }
          .presentationDetents([.large])
        }
      }
    }
  }

  private func fileCard(_ file: Change.File, diff: Change, inline: Bool) -> some View {
    let shape = RoundedRectangle(cornerRadius: FactoryRadius.container, style: .continuous)
    return VStack(alignment: .leading, spacing: 0) {
      HStack(alignment: .firstTextBaseline, spacing: FactorySpacing.sm) {
        VStack(alignment: .leading, spacing: FactorySpacing.xs) {
          Text(verbatim: file.path).factoryFont(.code).foregroundStyle(theme.heading).multilineTextAlignment(.leading)
            .fixedSize(horizontal: false, vertical: true)
          HStack(spacing: FactorySpacing.md) {
            Text("+\(file.added)").foregroundStyle(theme.text(.success))
            Text("−\(file.removed)").foregroundStyle(theme.text(.danger))
            if file.isBinary { Text("Binary").foregroundStyle(theme.text(.attention)) }
          }.factoryFont(.codeSmall)
        }
        Spacer(minLength: FactorySpacing.xs)
        if !inline { Image(systemName: "chevron.right").foregroundStyle(theme.textSecondary).accessibilityHidden(true) }
      }
      .padding(FactorySpacing.md).frame(maxWidth: .infinity, alignment: .leading).background(theme.surfaceAlt)
      if inline {
        LazyVStack(alignment: .leading, spacing: 0) {
          ForEach(file.lines, id: \.self) { index in
            let row = DiffLinePresentation.make(diff.lines[index])
            FactoryDiffLine(kind: row.kind, content: row.content)
          }
        }
      }
    }
    .background(theme.surface).clipShape(shape)
    .overlay(shape.strokeBorder(theme.border, lineWidth: FactoryMetrics.borderWidth))
  }
}
