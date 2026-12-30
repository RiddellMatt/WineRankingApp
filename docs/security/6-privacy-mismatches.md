# 6. Privacy mismatches

Checked 2026-12-24 and 2026-12-25, and brought up to date 2026-12-30. What the proof words mean: [README](README.md). What the app does is in [Data rules](3-data-rules.md).

## Mismatches for Matt

Between the app and the policy, the [privacy manifest](../../ios/App/App/PrivacyInfo.xcprivacy) or the App Privacy answers planned in [launch readiness](../LAUNCH_READINESS.md) (section b.2). The list is as found; [where each stands](#where-each-stands) says what was done. App Store Connect: 12 data types published on 2026-12-29, matching launch readiness (Record: checked by screenshot).

1. **Photos.** The manifest says they aren't linked to the person. Wine and profile photos are stored under the account.
2. **Location.** The manifest and answers say coarse. "Use current location" sends the position unrounded, which Apple counts as precise at three or more decimals.
3. **Notes, ratings and places** (Apple: Other User Content) are in neither the manifest nor the answers.
4. **Name and account ID** (Apple: Name, User ID) are in neither.
5. **Device ID** is declared for ads only. The push token and install ID are used to run the app.
6. **Friends and links.** The policy says data is shared only with service providers. Friends see the cellar, notes and photos, and a shared link is public (#550).
7. **Stored photos.** The policy mentions scan photos, not that wine and profile photos are kept, or that anyone with a photo's address can open it.
8. **Left out of the policy:** Resend and GitHub Pages (companies); the install ID, time zone, blocks and reports (data).
9. **Deletion.** The [delete-account page](../../public/delete-account.html) says nothing stays in the database. Some does, including entries in Supabase's sign-in log (#621): see [what deletion leaves](3-data-rules.md#what-deleting-an-account-removes).
10. **Gemini.** Settled by #616: the policy and the app both say that scan photos go to Google and what Google does with them, and the app asks first. Both describe the paid tier, which is on since 2026-12-26 (#597).
11. **"Anonymous usage stats"** is the switch's name in the app. The events carry the account ID, as the policy says.
12. **How long and where.** The policy gives no storage times or countries (Canada and the US).
13. **iPhone camera and photo permissions** mention scanning only, not wine and profile photos (Code: [`Info.plist`](../../ios/App/App/Info.plist), [`WinePhotoField.tsx`](../../src/components/WinePhotoField.tsx)).

Also compared: email, purchases, usage, crashes, ad data and tracking. No other mismatch was found in those.

## Where each stands

Issue #642, 2026-12-25. Words and declarations only: what the app collects, stores and sends is the same.

| # | State | Changed in |
|---|---|---|
| 1 | Fixed: linked to the person | Manifest, planned answers |
| 2 | Fixed: Precise Location. The policy says the position is sent as precisely as the phone gives it | Manifest, planned answers, policy |
| 3 | Fixed: Other User Content added | Manifest, planned answers |
| 4 | Fixed: Name and User ID added | Manifest, planned answers, policy |
| 5 | Fixed: App Functionality added to Device ID | Manifest, planned answers, policy |
| 6 | Fixed in the policy. The app says a link is public since #550 | Policy |
| 7 | Fixed | Policy |
| 8 | Fixed: Resend, the website host (Cloudflare since 2026-12-26), install ID, time zone, blocks and reports | Policy |
| 9 | Fixed in words: a "What stays" list. Our database's copy of the sign-in log was switched off and cleared on 2026-12-27 (#621). Supabase's own logs stay | Delete-account page, policy |
| 10 | Fixed 2026-12-26 by #616 (#639). Phones ask since TestFlight build 131 | App, policy |
| 11 | Fixed: "Share usage stats". Phones show it since TestFlight build 131 | App, policy |
| 12 | Fixed for what could be checked. Not stated in the policy: database backups are kept 7 days (Record: Matt read the dashboard on 2026-12-29). Not checked: how long PostHog events and Supabase's own logs are kept | Policy |
| 13 | Fixed. Phones show it since TestFlight build 131 | `Info.plist` |

Two more answers, not among the 13, went into the manifest and the planned answers on 2026-12-25 ([#645](https://github.com/RiddellMatt/WineRankingApp/pull/645)): **Contacts** for the friends list (App Functionality, linked, not tracking), and the **Analytics** purpose for **Device ID**, because PostHog keeps a random ID for each install.

Matt entered the answers from launch readiness in App Store Connect and published them on 2026-12-29 (Record: checked by screenshot).
