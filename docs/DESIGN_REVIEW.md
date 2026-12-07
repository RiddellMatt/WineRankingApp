# Decanti design review — December 2026

I reviewed the app by running it on an iPhone 14–sized screen and on desktop. I logged a few wines, then looked at every tab, the add flow, the share sheet, and Stats. I also read the code behind each problem. Items are ordered by how much I expect them to affect activation and revenue.

## Status (December 6)

Done: everything under Bugs, Flow and UX, and Visual design, plus predicted scores, lazy loading, crash reporting, and tests in CI. Manual entry stays a full button next to Scan label.

Decided: Wine Wrapped and Gift Pro wait until after the January launch. Head-to-head already exists for wines from the same night; across nights it is hard to compare from memory, so it is not planned. Type pills already had a colour per type; the Prosecco looked red only because it was saved as Red.

Still open: the App.tsx split, "Pick 3 wines you've loved" onboarding, a Scan tab, and one icon set throughout.

December 7: decantiwine.com became a landing page that sends people to the App Store and Google Play. The app no longer runs on the web, Pro is sold only in the apps, and Stripe is gone, so the desktop two-column layout is dropped.

## The five changes that matter most

1. **Make logging a wine take three taps, not eight.** Today the path is **+ → Add wine → My cellar → Enter manually**, and then a form about 2,000px tall shown through a 413px window. The rating, which is the point of the app, sits below the prices and the place. Every extra step cuts how many people reach wine #3, and wine #3 is when the review prompt and the habit kick in.
2. **Show the payoff right after saving.** After you save, the app stays on the Add tab. Instead, jump to the cellar and animate the new wine into its spot, for example "#2 of 5 — just behind your Barolo". That moment is the product. Today it happens off-screen.
3. **Put the wines above the fold in the cellar.** On a phone, three stat cards, a search box, sort, filters, and Export/Import fill the whole first screen. People open the app to see their wines.
4. **Tease Stats with the person's own data.** The locked Stats tab shows a generic emoji chart and a paragraph. A blurred preview of *their* numbers ("Your sweet-spot price: $██") sells Pro far better.
5. **Ask fewer questions up front.** First launch opens a "Great taste / Both / Great value" question before the person has seen anything. Default to "Both equally" and offer the choice after the third rated wine, when the question makes sense.

## Bugs

### Fixed in this review
| Bug | Fix |
|---|---|
| Wines saved without a rating got medals and ranks (#1 gold, #2 silver…), sorted alphabetically | Only rated wines are ranked. Unrated wines show "–" (`src/App.tsx` rankById, `WineCard`) |
| The share sheet sat under the tab dock (z-index 120 vs 200), hiding its **Cancel** button | Share sheet raised above the dock |
| Cancelling the App Store / Play purchase sheet still showed "Pro is active" (fixed earlier) | Purchase now returns `cancelled` |

### Still open
| Bug | Where | Suggested fix |
|---|---|---|
| **Wine type defaults to Red.** A wine named "Prosecco" was saved as RED, while its taste card showed "Fizzy" | `WineForm.tsx:95` | Infer type from the name and varietal as the person types (Prosecco, Champagne, Cava → Sparkling; Sancerre, Chablis → White). Fall back to "Choose type" rather than Red |
| **Score hidden behind the heart** on wider screens: the "10" collides with the favorite button | `WineCard` header | Reserve space for the heart, or move it under the score |
| **Filter row misaligned**: "Type" sits alone on one row and "Favorites" is right-aligned on the next | `CellarFilterBar` | One horizontal row of chips: `All · Red · White · Sparkling · ♥` |
| **Signing in with more than 8 offline wines silently keeps only 8.** The rest stay in local storage, but the app never offers them again | `App.tsx` cloud cellar load | Say "8 of 14 wines uploaded. Go Pro to bring the rest", and retry the upload after purchase |
| **Native `window.confirm`** asks "Upload N wines to your account?" On iOS this dialog shows a web-style title and looks broken inside an app | `App.tsx` cloud cellar load | Use an in-app sheet |
| **Search placeholder is cut off** on phones ("Name, winery, regi") | Cellar search | Shorter placeholder: "Search your cellar" |
| **Tab bar lock badge** floats above the Stats icon, outside the bar's rhythm | Tab dock | Small lock dot on the icon's corner, or none (the paywall explains it) |
| **Three celebrations at once** after the first rated wine: "+13 points", "LEVEL UP", and a share sheet titled "Share this page" | Save flow | Queue them. Points first, then a share prompt that shows the card itself and says why ("Your new #1 — share it?") |
| **4 test files fail** on a missing `.ts` extension (`friend-level`, `progress-cache`, `progress-reset`, `xp-feedback`), and no tests run in CI | `scripts/`, `deploy.yml` | Fix the imports and add `node --test` to the deploy workflow |

## Flow and UX

**Adding a wine (highest impact)**
- Collapse the two choosers. The + button should open the camera, with **Type it instead** and **Want to try** as small secondary options. A label scan is the fastest way to log, and free users already get on-device OCR.
- Rebuild the form as **name → rating → save**, with everything else (prices, place, taste sliders, tags, photos, notes) behind **More details**. The rating should be the largest thing on screen.
- Let the sheet take the full height. The fixed header plus the two-button footer (Add + Cancel, with ✕ also in the header) leave 413px for content. Drop **Cancel**; the ✕ is enough.
- After saving, show the rank reveal (top 5, point 2). Offer **Add another** for people logging a tasting night.

**Cellar**
- Turn the stat cards into one compact line: `4 wines · avg 8.3 · ★ Barolo`. Make the free-plan counter ("4 / 8") a small chip that turns amber at 6.
- Put search and sort on one row, with filters as chips below. Move Export/Import into More → Data.
- Collapsed cards should show rank, name, vintage, type dot, and score. Today the expanded card puts taste sliders and pairings first, which gets long fast.

**Stats (Pro)**
- Show the real charts blurred, with one number visible as a hook, such as "You rate Italian reds 1.4 points higher than anything else". Then the Pro sheet.
- Replace the 📊 emoji with the app's own line icon; system emoji look off-brand next to the custom icons.

**More**
- The four groups (Your Decanti, Preferences, Account, Help & About) all start closed, so the screen is four bars with nothing in them. Show the rows directly; the content is short. Put **Decanti Pro** at the top with its status.

**Onboarding**
- Skip the ranking question at launch (point 5).
- Seed the cellar faster: "Pick 3 wines you've loved", from a searchable list of 200 common bottles. That gives the menu scan something to work with on day one.

## Visual design

- **Tab bar has no labels.** Icon-only tabs (list, +, bars, ···) are hard to learn. Add short labels: Cellar, Add, Stats, More. Consider a **Scan** tab: the menu scan is your headline feature, yet it sits one level down inside Add.
- **Mixed icon styles.** 📷, 📊, 🔒 and 🛒 emoji sit next to custom line icons. Use one icon set.
- **Uppercase, letter-spaced labels everywhere** (ENJOYMENT, VALUE, TASTE CHARACTERISTICS, SEARCH, SORT BY, FILTER BY). When everything is a heading, nothing is. Keep caps for one level only.
- **Type pills are all wine-red.** Give each type its own color (garnet for red, straw for white, pink for rosé, gold for sparkling). Then a mislabelled Prosecco is obvious at a glance.
- **Desktop is a stretched phone.** At 1280px the content is a single 840px column with a top tab row. For the website, a two-column layout (list + selected wine) would feel intentional. This is low priority while the apps lead.
- **The dark wine palette is strong.** Keep it. The paywall and the medal badges already feel premium.

## Feature ideas, ranked for revenue

1. **"You'll probably rate this 8.2."** Predict a score for any scanned label or menu wine from the person's history. This makes the menu scan feel magic and is a clear Pro reason. The building blocks (`menuMatch.ts`, varietal and region averages) already exist.
2. **A year-end "Wine Wrapped" recap.** Top 5 bottles, favorite region, most-drunk grape, total bottles — as share cards. It's December: ship a simple version now, and the shares double as Instagram content.
3. **Head-to-head rating.** After rating, ask "Better or worse than your Barolo?" two or three times to place the wine precisely. It's faster than a slider and makes rankings feel earned.
4. **Store-shelf mode.** Scan a bottle in a shop and see the predicted score, plus how it compares to bottles you've liked at that price. People decide at the shelf, so this is a purchase-moment feature.
5. **Home-screen widget and shortcut** ("Scan a wine list") so the restaurant moment is one tap from the lock screen.
6. **Gift Pro.** Wine people buy gifts. A gift link for a year of Pro is a holiday revenue line.
7. **Cellar inventory** (bottles you own, how many, drink-by dates) as a later, higher tier. Collectors pay for this.

## Technical health

- **`App.tsx` is about 2,100 lines** and holds most state and handlers. Split it by tab (Cellar, Add, Stats, More) with a small store or context; it will make the changes above much safer.
- **The main bundle is 798 KB (232 KB gzipped).** Lazy-load Stats, Passport, Friends and the share-card renderer to speed up the website's first load.
- **No crash reporting.** PostHog can capture exceptions; turn it on in the project settings, or add Sentry, before launch.
- **Lint has 2 errors** in `scripts/configure-admob-ios-app-id.mjs` (a function name starting with `use` trips the React hooks rule). Renaming it fixes both.

## Suggested order

1. Before store submission: type inference, the 8-wine upload message, the in-app upload sheet, and fixing the 4 tests.
2. First sprint after launch: the quick-log flow, the rank reveal, the compact cellar header, and tab labels.
3. Then: the Stats teaser, predicted scores, and Wine Wrapped (in time for the holidays if you move quickly).
