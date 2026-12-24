### Apple Developer, Xcode and Codemagic

- [ ] **Set up the home-screen widget** (2026-12-12, phase 2 features PR #302)
  Follow `mobile/WIDGET_SETUP.md`: create the App Group and the widget's App ID in Apple Developer, add the Widget Extension target in Xcode with the ready-made `ios/DecantiWidget/DecantiWidget.swift`, and add its provisioning profile in Codemagic. Then tell Claude, who adds the small native piece that feeds it.
  Why: a widget needs a new signed app extension and an App Group, which only the account owner can create; adding them from code alone would break TestFlight signing.
