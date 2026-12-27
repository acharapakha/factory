import FactoryModel
import FactoryTheme
import SwiftUI

/// The one way in which both apps show a title that somebody else wrote: where it comes from, and then the title in
/// quotation marks. So it can't pass for a statement of the factory.
public struct OutsideTitleView: View {
  @Environment(\.factoryTheme) private var theme
  private let title: OutsideTitle?
  private let style: FactoryTypeStyle
  private let isHeading: Bool
  private let lines: Int?
  private let otherwise: String

  /// `otherwise` is what the app itself calls it when nobody has given it a title.
  public init(
    _ title: OutsideTitle?, _ style: FactoryTypeStyle, isHeading: Bool = false, lines: Int? = nil,
    otherwise: String = "No title"
  ) {
    (self.title, self.style, self.isHeading, self.lines, self.otherwise) = (title, style, isHeading, lines, otherwise)
  }
  public var body: some View {
    VStack(alignment: .leading, spacing: 2) {
      if let title { Text(title.sourceText).factoryFont(.caption).foregroundStyle(theme.textSecondary) }
      Text(verbatim: title?.quoted ?? otherwise).factoryFont(style).foregroundStyle(theme.textStrong)
        .multilineTextAlignment(.leading).lineLimit(lines)
        .fixedSize(horizontal: false, vertical: lines == nil)
    }
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(isHeading ? .isHeader : [])
  }
}
