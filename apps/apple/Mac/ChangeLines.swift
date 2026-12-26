import FactoryModel
import FactoryTheme
import SwiftUI

/// The change as plain lines, nothing left out. The native diff view takes the place of this one view.
struct ChangeLines: View {
  @Environment(\.factoryTheme) private var theme
  let change: Change

  var body: some View {
    LazyVStack(alignment: .leading, spacing: 0) {
      ForEach(change.lines.indices, id: \.self) { FactoryDiffLine(change.lines[$0]) }
    }
    .background(theme.surface)
    .clipShape(.rect(cornerRadius: FactoryRadius.container))
  }
}

extension FactoryDiffLine {
  /// The kind comes from the change, never from the first sign: a file's header also starts with `---`.
  init(_ line: Change.Line) {
    if line.text.hasPrefix("!") {
      self.init(kind: .notice, content: String(line.text.dropFirst()))
      return
    }
    switch line.kind {
    case .added: self.init(kind: .added, content: String(line.text.dropFirst()))
    case .removed: self.init(kind: .removed, content: String(line.text.dropFirst()))
    case .context:
      self.init(kind: .context, content: line.text.hasPrefix(" ") ? String(line.text.dropFirst()) : line.text)
    case .hunk, .header: self.init(kind: .hunk, content: line.text)
    }
  }
}
