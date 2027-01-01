# App Store featuring nomination (#455)

**Sent on 2026-12-22**, after Matt approved the Before → after in chat. One `asc-ops --write` run: the description PATCH returned 200 and the nomination POST returned 201, state `SUBMITTED`, id `449e5031-2fe6-45dd-b40c-98178f1e30af`. Apple accepted a nomination for an app that has not been released yet, the noon UTC dates, territory `USA` and locale `en-US` (returned as `EN-US`). The rest of this file is the record of what was sent. To change the dates later, PATCH `/v1/nominations/449e5031-2fe6-45dd-b40c-98178f1e30af` with a new approval; the type and the related app cannot be changed.

Recheck the texts if scans, limits, journeys or friends change before release.

## Fields

| App Store Connect field | API name | Value | Status |
| --- | --- | --- | --- |
| Name | `name` | Decanti launch: wine journal and menu scanner | |
| Type | `type` | `APP_LAUNCH` (App Launch) | |
| Related app | `relatedApps` | 6829230183 (Decanti) | |
| Publish start date | `publishStartDate` | 2027-01-26 | default, Matt to confirm |
| Publish end date | `publishEndDate` | 2027-01-31 | default, Matt to confirm |
| Device families | `deviceFamilies` | `IPHONE` | |
| Countries | `supportedTerritories` | United States (`USA`) | default, Matt to confirm |
| Localizations | `locales` | `en-US` | confirm by the read before the run |
| Pre-order | `preOrderEnabled` | false | default, Matt to confirm |
| Launch in select markets first | `launchInSelectMarketsFirst` | false | |
| In-App Events | `hasInAppEvents` | false | |
| Supplemental materials links | `supplementalMaterialsUris` | none (left out of the request) | default, Matt to confirm |
| Submit now, not a saved draft | `submitted` | true (stays editable, except the type and the related app) | default, Matt to confirm |
| Description | `description` | below | |
| Helpful Details | `notes` | below | |

Also default, Matt to confirm: replacing the competitor names in the live store description (see Before → after), and keeping "Made by a very small independent studio in South Carolina." in Helpful Details.

## Texts that go to Apple

### Name (45 of 60 characters)

> Decanti launch: wine journal and menu scanner

### Description (617 of 1,000 characters)

> Decanti is a wine journal for iPhone that helps you remember what you liked and pick your next bottle. Scan a restaurant wine list or a shop shelf and each wine gets a match score based on your own ratings. Scan a label to start an entry, score the bottle out of 10, and Decanti keeps your cellar ranked. Save bottles you want to try, follow taste journeys across grapes and regions, and add friends to see the bottles they share. You can try it without an account. A free account includes a 20-wine cellar and a few AI scans, with ads. Decanti Pro adds an unlimited cellar, more scans, predicted scores and insights.

### Helpful Details / notes (336 of 500 characters)

> Most wine lists don't tell you what you will like. Decanti matches the list to your own ratings, not to a crowd's. It is made for casual drinkers as much as collectors: no wine knowledge needed. A short taste quiz gives match scores a starting point before you have rated much. Made by a very small independent studio in South Carolina.

## What backs each sentence

Not sent to Apple.

| Sentence | Backed by |
| --- | --- |
| Name: wine journal and menu scanner | `src/components/WineForm.tsx`, `src/components/MenuScan.tsx` |
| Wine journal for iPhone; remember what you liked, pick your next bottle | `docs/ARCHITECTURE.md` (iOS first), `src/lib/wineDb.ts`, `src/components/ScanHub.tsx` |
| Scan a wine list or shop shelf; each wine gets a match score from your ratings | `src/components/MenuScan.tsx` (the % match on every scored card), `src/menuMatch.ts`, `supabase/functions/scan-menu/index.ts` (shelf mode). Shelf scans need a guest or saved account and an AI scan. A wine with nothing to go on showed a neutral 50% when this was sent. Note, 2026-12-24 (#565): from the next build it shows "Not enough to match this one" ("score" until #1017) and no percentage; the texts sent to Apple are unchanged |
| Scan a label, score out of 10, cellar stays ranked | `src/lib/labelScanApi.ts`, `src/lib/scoreScale.ts`, `src/lib/ranking.ts` |
| Save bottles to try | `src/lib/wishlist.ts`, `src/config.ts` (5 on the free plan) |
| Taste journeys across grapes and regions | `src/lib/journeys.ts`, `src/components/WinePassport.tsx` |
| Add friends to see the bottles they share | `src/components/FriendsPanel.tsx`, `src/components/FriendCellarView.tsx` (needs a saved account) |
| Try it without an account | `src/components/AuthScreen.tsx` ("Try it first"), `src/context/AuthContext.tsx` |
| Free account: 20-wine cellar, a few AI scans, ads | `src/config.ts` (`FREE_WINE_LIMIT`), `supabase/functions/_shared/scanQuota.ts` (5 scans), `src/lib/adConfig.ts` |
| Pro: unlimited cellar, more scans, predicted scores, insights | `src/config.ts` (30 a month each), `src/components/PredictedScore.tsx`, `src/components/StatsTeaser.tsx`, `src/App.tsx` |
| Matches the list to your own ratings, not a crowd's | `src/menuMatch.ts` (the score uses the person's cellar and quiz only; friends' ratings show on a separate line) |
| Casual drinkers and collectors, no wine knowledge needed | `docs/TASTE_QUIZ.md` (built for beginners), `src/components/TasteQuiz.tsx` |
| Short taste quiz gives a starting point | `src/lib/tasteQuiz.ts` (`quizFit`), used by `src/menuMatch.ts` |
| Very small independent studio in South Carolina | Matt's to confirm; not a code claim |

### One change from the spec's notes

The spec had: "A basic scan reads text on the phone, so it still works with a weak restaurant signal." It runs on the phone, but `parseMenuWines` in `src/menuMatch.ts` only picks up a line that starts with a year or "NV" and ends in a bare price from 8 to 99. "2021 Sancerre Domaine Vacheron 18" is read; the same line with "$18", with the year after the name, or with a price of 120 is not. Too narrow to claim to Apple, so the taste quiz sentence replaces it.

## Requests

Format of `scripts/asc/run.py`. The names and required attributes of the two write bodies were checked against Apple's API reference on 2026-12-23 (`NominationCreateRequest`, `AppStoreVersionLocalizationUpdateRequest`, `DeviceFamily`).

**To confirm**, because the reference does not settle them:

1. `publishStartDate` and `publishEndDate` are `date-time`. Noon UTC is our choice, so the calendar date is the same in US time zones.
2. The territory id `USA` and the locale string `en-US`.
3. Whether Apple accepts a nomination for an app that has never been released. Only the write can tell.
4. That `notes` is the field shown as "Helpful Details" (the reference gives it no description).
5. The 60, 1,000 and 500 limits come from Apple's nominations template, not the API reference.
6. The read path `appAvailabilityV2` (the older `/v2/appAvailabilities/{id}` returned 404).

### 1. Read immediately before (GET only, no approval needed)

```json
[
  {
    "method": "GET",
    "path": "/v1/apps/6829230183/appStoreVersions?filter[platform]=IOS&include=appStoreVersionLocalizations"
  },
  {
    "method": "GET",
    "path": "/v1/nominations?filter[state]=DRAFT&include=relatedApps"
  },
  {
    "method": "GET",
    "path": "/v1/nominations?filter[state]=SUBMITTED&include=relatedApps"
  },
  {
    "method": "GET",
    "path": "/v1/nominations?filter[state]=ARCHIVED&include=relatedApps"
  },
  {
    "method": "GET",
    "path": "/v1/apps/6829230183/appAvailabilityV2"
  }
]
```

- In the first response, take the `id` of the `appStoreVersionLocalizations` item whose `locale` is `en-US`. It was `99fe34c6-72ab-497f-89e3-9620c302ed72` in the read on 2026-12-22, and the requests below use it. If it is different now, stop and show Matt the new requests.
- Compare that item's whole `description` with the "old" text under Before → after. If it differs anywhere, stop: rebuild the new text from what is live and show Matt again.
- If a nomination for the launch now exists, stop: it is updated, not duplicated.
- The availability read is last because a run stops at its first failure.

### 2. The one `--write` run

The PATCH sends the whole description with one sentence changed. It goes first; the nomination is last.

```json
[
  {
    "method": "PATCH",
    "path": "/v1/appStoreVersionLocalizations/99fe34c6-72ab-497f-89e3-9620c302ed72",
    "body": {
      "data": {
        "type": "appStoreVersionLocalizations",
        "id": "99fe34c6-72ab-497f-89e3-9620c302ed72",
        "attributes": {
          "description": "Photograph a restaurant wine list and see which bottles match your taste.\nRate the wines you drink, and Decanti ranks them for you.\nThe next time someone hands you the list, you know where to start.\n\nSCAN THE LIST OR THE SHELF\nTake a photo of a wine list or a shop shelf. Each wine Decanti reads gets a match score based on what you have already rated, with reasons why.\n\nA RANKING THAT IS YOURS\nScore each bottle out of 10, for enjoyment and, if you like, value. You choose which counts more. Had two bottles the same night or week? Decanti can ask which you liked more and set the score to match.\n\nYOUR WINE JOURNAL\n- Scan a label to start an entry\n- Keep the price, place, date, photos and tasting notes\n- Save bottles you want to try\n- See pairing ideas for what you have logged\n\nWITH FRIENDS\nAdd friends to see the bottles they share and compare your wine passports, region by region.\n\nBRING YOUR HISTORY\nImport your history from a spreadsheet or another wine app's export. The free cellar takes up to 20 wines; the rest wait until you have Pro.\n\nFREE TO START\nTry it without an account (2 AI scans). With a free account you get 5 AI scans in total, a cellar of 20 wines and a wishlist of 5. The free version shows ads.\n\nDECANTI PRO\n- Unlimited cellar and wishlist\n- 30 label scans and 30 menu or shelf scans a month\n- Predicted scores: how much you would probably like a bottle\n- Insights: your favorite regions, best-value bottles and sweet-spot price\n- Full history import and export\n\nPro is $59.99 a year, with a 14-day free trial for new subscribers, or $6.99 a month (US prices). Payment is charged to your Apple Account. The subscription renews automatically unless you cancel at least 24 hours before the end of the period. Manage or cancel it in your Apple Account settings.\n\nTerms of use: https://decantiwine.com/terms.html\nPrivacy policy: https://decantiwine.com/privacy.html\n\nDecanti is for people of legal drinking age."
        }
      }
    }
  },
  {
    "method": "POST",
    "path": "/v1/nominations",
    "body": {
      "data": {
        "type": "nominations",
        "attributes": {
          "name": "Decanti launch: wine journal and menu scanner",
          "type": "APP_LAUNCH",
          "description": "Decanti is a wine journal for iPhone that helps you remember what you liked and pick your next bottle. Scan a restaurant wine list or a shop shelf and each wine gets a match score based on your own ratings. Scan a label to start an entry, score the bottle out of 10, and Decanti keeps your cellar ranked. Save bottles you want to try, follow taste journeys across grapes and regions, and add friends to see the bottles they share. You can try it without an account. A free account includes a 20-wine cellar and a few AI scans, with ads. Decanti Pro adds an unlimited cellar, more scans, predicted scores and insights.",
          "notes": "Most wine lists don't tell you what you will like. Decanti matches the list to your own ratings, not to a crowd's. It is made for casual drinkers as much as collectors: no wine knowledge needed. A short taste quiz gives match scores a starting point before you have rated much. Made by a very small independent studio in South Carolina.",
          "submitted": true,
          "publishStartDate": "2027-01-26T12:00:00Z",
          "publishEndDate": "2027-01-31T12:00:00Z",
          "deviceFamilies": [
            "IPHONE"
          ],
          "locales": [
            "en-US"
          ],
          "preOrderEnabled": false,
          "launchInSelectMarketsFirst": false,
          "hasInAppEvents": false
        },
        "relationships": {
          "relatedApps": {
            "data": [
              {
                "type": "apps",
                "id": "6829230183"
              }
            ]
          },
          "supportedTerritories": {
            "data": [
              {
                "type": "territories",
                "id": "USA"
              }
            ]
          }
        }
      }
    }
  }
]
```

### 3. Read back

```json
[
  {
    "method": "GET",
    "path": "/v1/apps/6829230183/appStoreVersions?filter[platform]=IOS&include=appStoreVersionLocalizations"
  },
  {
    "method": "GET",
    "path": "/v1/nominations?filter[state]=SUBMITTED&include=relatedApps,supportedTerritories"
  }
]
```

The nomination should show as `SUBMITTED` with the values above, and the description as approved. Nothing here submits the app for review or changes a price.

## Before → after

### Nomination

Before: none (read 2026-12-23: no nomination in `DRAFT`, `SUBMITTED` or `ARCHIVED`).

After: one `SUBMITTED` App Launch nomination with the values under [Fields](#fields) and the three [texts](#texts-that-go-to-apple).

### Store description (version 1.0, en-US): one sentence

| Old | New |
| --- | --- |
| Import your export from Vivino or CellarTracker, or a spreadsheet. | Import your history from a spreadsheet or another wine app's export. |

It gives up saying which imports work. Apple can reject other apps' names in listing text. Default, Matt to confirm.

Full text, old (1935 of 4,000 characters; the same, byte for byte, as the live text read from App Store Connect on 2026-12-22; read it again just before the write):

```
Photograph a restaurant wine list and see which bottles match your taste.
Rate the wines you drink, and Decanti ranks them for you.
The next time someone hands you the list, you know where to start.

SCAN THE LIST OR THE SHELF
Take a photo of a wine list or a shop shelf. Each wine Decanti reads gets a match score based on what you have already rated, with reasons why.

A RANKING THAT IS YOURS
Score each bottle out of 10, for enjoyment and, if you like, value. You choose which counts more. Had two bottles the same night or week? Decanti can ask which you liked more and set the score to match.

YOUR WINE JOURNAL
- Scan a label to start an entry
- Keep the price, place, date, photos and tasting notes
- Save bottles you want to try
- See pairing ideas for what you have logged

WITH FRIENDS
Add friends to see the bottles they share and compare your wine passports, region by region.

BRING YOUR HISTORY
Import your export from Vivino or CellarTracker, or a spreadsheet. The free cellar takes up to 20 wines; the rest wait until you have Pro.

FREE TO START
Try it without an account (2 AI scans). With a free account you get 5 AI scans in total, a cellar of 20 wines and a wishlist of 5. The free version shows ads.

DECANTI PRO
- Unlimited cellar and wishlist
- 30 label scans and 30 menu or shelf scans a month
- Predicted scores: how much you would probably like a bottle
- Insights: your favorite regions, best-value bottles and sweet-spot price
- Full history import and export

Pro is $59.99 a year, with a 14-day free trial for new subscribers, or $6.99 a month (US prices). Payment is charged to your Apple Account. The subscription renews automatically unless you cancel at least 24 hours before the end of the period. Manage or cancel it in your Apple Account settings.

Terms of use: https://decantiwine.com/terms.html
Privacy policy: https://decantiwine.com/privacy.html

Decanti is for people of legal drinking age.
```

The new text (1937 characters) is the same with that sentence replaced; it is the `description` in the PATCH above.

## If the API refuses

Report a 403, a 404, a rejected write, or a blocked or failed build (the spend guard included) as it is. Do not retry around it. If the API cannot create the nomination, add a dated file to `docs/owner-todo/open/` with these steps:

1. App Store Connect > Apps > Decanti > Featuring > Nominations > + > Create Nomination > App Launch.
2. Enter each value from [Fields](#fields) and the three [texts](#texts-that-go-to-apple).
3. Choose Submit Nomination. Submit by 2027-01-05.

Why it matters: a nomination is a chance of free reach at launch, and Apple asks for at least 2 to 3 weeks' notice.

If only the description PATCH fails, the nomination is not sent (the run stops there). Report it and ask before a new run.

If the PATCH succeeds and the nomination is refused, the description has already changed. Report both. A new run needs a new approval and sends only the nomination.
