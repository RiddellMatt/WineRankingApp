import AppIntents
import UIKit

/// "Hey Siri, scan a wine list in Decanti" (DEVELOPMENT_PLAN #32).
/// Opens the app on the Add tab, ready to scan, through the same
/// com.northline.decanti://scan link the Friday dinner push uses
/// (parseMobileDeepLink in src/lib/mobileDeepLinks.ts).
@available(iOS 16.0, *)
struct ScanWineListIntent: AppIntent {
    static var title: LocalizedStringResource = "Scan a Wine List"
    static var description = IntentDescription("Opens Decanti ready to scan a wine list or a shop shelf.")
    static var openAppWhenRun: Bool = true

    @MainActor
    func perform() async throws -> some IntentResult {
        if let url = URL(string: "com.northline.decanti://scan") {
            await UIApplication.shared.open(url)
        }
        return .result()
    }
}

/// Shows the shortcut in the Shortcuts app and Spotlight without any setup,
/// and gives Siri the phrases. Every phrase must name the app.
@available(iOS 16.0, *)
struct DecantiShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: ScanWineListIntent(),
            phrases: [
                "Scan a wine list in \(.applicationName)",
                "Scan the wine list with \(.applicationName)",
                "Open \(.applicationName) wine scan",
            ],
            shortTitle: "Scan Wine List",
            systemImageName: "doc.text.viewfinder"
        )
    }
}
