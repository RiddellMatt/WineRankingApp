import SwiftUI
import WidgetKit

// Home-screen widget (DEVELOPMENT_PLAN #31): your current #1 wine and your
// streak. NOT in the Xcode project yet: it needs a Widget Extension target and
// an App Group, which only the account owner can create. Steps are in
// mobile/WIDGET_SETUP.md. Until then this file isn't compiled.
//
// The app writes these keys to the App Group's UserDefaults whenever the
// cellar changes (see WIDGET_SETUP.md, "Feeding the widget").

private let appGroup = "group.com.northline.decanti"

struct CellarSnapshot {
    var topName: String
    var topWinery: String
    var topScore: String
    var streakWeeks: Int
    var wineCount: Int

    static let placeholder = CellarSnapshot(
        topName: "Barolo Riserva", topWinery: "Marchesi di Barolo", topScore: "9.5", streakWeeks: 3, wineCount: 16
    )

    static func load() -> CellarSnapshot? {
        guard let defaults = UserDefaults(suiteName: appGroup),
              let name = defaults.string(forKey: "widget.topName"), !name.isEmpty
        else { return nil }
        return CellarSnapshot(
            topName: name,
            topWinery: defaults.string(forKey: "widget.topWinery") ?? "",
            topScore: defaults.string(forKey: "widget.topScore") ?? "",
            streakWeeks: defaults.integer(forKey: "widget.streakWeeks"),
            wineCount: defaults.integer(forKey: "widget.wineCount")
        )
    }
}

struct CellarEntry: TimelineEntry {
    let date: Date
    let snapshot: CellarSnapshot?
}

struct CellarProvider: TimelineProvider {
    func placeholder(in context: Context) -> CellarEntry {
        CellarEntry(date: .now, snapshot: .placeholder)
    }

    func getSnapshot(in context: Context, completion: @escaping (CellarEntry) -> Void) {
        completion(CellarEntry(date: .now, snapshot: context.isPreview ? .placeholder : CellarSnapshot.load()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<CellarEntry>) -> Void) {
        // The app asks WidgetKit to reload when the cellar changes; this is a fallback.
        let next = Calendar.current.date(byAdding: .hour, value: 6, to: .now) ?? .now
        completion(Timeline(entries: [CellarEntry(date: .now, snapshot: CellarSnapshot.load())], policy: .after(next)))
    }
}

struct CellarWidgetView: View {
    let entry: CellarEntry

    var body: some View {
        if let s = entry.snapshot {
            VStack(alignment: .leading, spacing: 4) {
                Text("YOUR #1")
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(.secondary)
                Text(s.topName)
                    .font(.headline)
                    .lineLimit(2)
                if !s.topWinery.isEmpty {
                    Text(s.topWinery)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
                Spacer(minLength: 0)
                HStack {
                    Text("\(s.topScore)/10")
                        .font(.subheadline.weight(.semibold))
                        .monospacedDigit()
                    Spacer()
                    if s.streakWeeks >= 2 {
                        Label("\(s.streakWeeks) wk", systemImage: "flame")
                            .font(.caption)
                            .labelStyle(.titleAndIcon)
                    }
                }
            }
            .widgetURL(URL(string: "com.northline.decanti://cellar"))
        } else {
            VStack(alignment: .leading, spacing: 6) {
                Text("Decanti")
                    .font(.headline)
                Text("Rate a wine and your #1 shows here.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            .widgetURL(URL(string: "com.northline.decanti://scan"))
        }
    }
}

@main
struct DecantiWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "DecantiCellar", provider: CellarProvider()) { entry in
            if #available(iOS 17.0, *) {
                CellarWidgetView(entry: entry).containerBackground(.fill.tertiary, for: .widget)
            } else {
                CellarWidgetView(entry: entry).padding()
            }
        }
        .configurationDisplayName("Your #1 wine")
        .description("Your top-ranked wine and your tasting streak.")
        .supportedFamilies([.systemSmall])
    }
}
