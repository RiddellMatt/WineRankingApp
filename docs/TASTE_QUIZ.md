# Taste quiz: design sketch

Status: built (2026-12-09). Code: `src/lib/tasteQuiz.ts`, `src/components/TasteQuiz.tsx`, `src/components/TasteCard.tsx`, migration `20261209_taste_prior.sql`.

## Why

A new account has an empty cellar, and the app's taste features need ratings to work:

- **Menu scan** (`matchParsedMenuWines` in `src/menuMatch.ts`) gives every wine a score of 50 with "New territory for your cellar" when the cellar is empty. Free users get 2 menu scans for the life of the account, so the first one can rank nothing.
- **Predicted scores** (`predictScore` in `src/lib/predictScore.ts`) return nothing until `PREDICTION_MIN_RATED` (3) wines are rated.

Swirl, the closest competitor, starts with a short taste questionnaire so its recommendations work from the first minute. A 60-second quiz gives Decanti the same start and makes the first menu scan useful.

## Goals

- About 60 seconds, all taps, no typing.
- Useful for beginners: questions about everyday tastes, not wine jargon.
- Useful for people who know wine: they can rate grapes directly.
- Skippable, and can be retaken from settings.
- Free for everyone. This is how people decide whether to keep the app, so it stays outside the paywall.
- Real ratings take over as they come in: the quiz is a starting guess, not a permanent setting.

## Flow

Runs once after sign-up, before the empty cellar. It comes before the existing ranking preference prompt (`RankingPreferenceModal`), which still appears after a few wines are rated.

0. **What brings you to Decanti?** (added 2026-12-15, asked first): Remember wines I've liked / Keep track of my collection / Learn more about wine / Share wines with friends. One tap, with the answers shuffled each time the quiz opens so order doesn't bias them. It doesn't change the taste profile; it's sent to analytics as the `user_intent` person property, so engagement and retention can be compared by kind of user (`docs/ANALYTICS.md`).
1. **Intro**: "Tell us how you like to drink. 60 seconds, and menu scans start working for you." Buttons: *Start* and *Skip for now*.
2. **What do you usually reach for?** Multi-select chips: Red, White, Rosé, Sparkling, Sweet or dessert, Orange, "I'm just starting out".
3. **Sweetness** (asked directly since 2026-12-11): "How sweet do you like your wine?" Dry / Dry but fruity / A touch sweet / Sweet. The lead line says fruity isn't the same as sweet.
4. **Feel**: "How should it feel when you sip?" Zesty / Fresh / Smooth. Signals acidity.
5. **Coffee or tea**: Strong and black / With a splash of milk / Sweet and milky / I don't drink either. Signals bitterness and tannin tolerance only.
6. **Texture**: "If wine were milk, you'd want…" Skim / Whole / Cream. Signals body.
7. **Bubbles**: Love them / Now and then / Rarely. Signals fizz, and adds to the Sparkling preference.
8. **Grapes you know** (optional, "Skip if you're not sure"): a grid of about 12 common grapes, each with *Love*, *Fine*, *Not for me* and *Haven't tried* (the default). The grapes: Cabernet Sauvignon, Merlot, Pinot Noir, Syrah/Shiraz, Malbec, Tempranillo, Chardonnay, Sauvignon Blanc, Pinot Grigio, Riesling, Prosecco, Rosé. Filter the grid by the types picked in step 2.
9. **Exploring**: "On a menu, do you…" Stick to what I know / Mix it up / Always try something new.
10. **Spend** (optional): what you usually pay for a bottle, in 4 ranges.
11. **Result screen** (see below).

Show a progress bar, and give every question a "Not sure" answer that leaves that axis unchanged.

**From scan results** (#493, 2026-12-23): menu and shelf results for someone with no ratings and no quiz show no percentages and no top pick, and offer the quiz above the list. Opened from there, the result screen has one next step, *See your matches*, which leads back to the same results, now ranked. The offer is for someone with no quiz and no rated wine. Whenever no wine on a list gets a real score from the cellar or the quiz, anyone else sees no percentages or top pick either, and one line: *We couldn’t rank these wines for you yet.* With at least one real score, the scored wines show their percentages, a real 50% too. A wine nothing is known about shows none (Matt, 2026-12-23, #537): it comes after every scored wine, low scores too, under that same line (*this wine* when there is only one), and is never a top pick.

**When wines share the same match** (#537; `src/lib/menuTies.ts`): the order, and "Top pick", go first to the colour the person rates higher on average, red or white. Without ratings of both, or when they are level, the types picked in the quiz decide. Then dry or sweet, the same way: their average for dry wines against sweet ones, or else the quiz's sweetness answer (*A touch sweet* and *Sweet* count as sweet). A step neither can answer is skipped. A rosé, sparkling or other wine loses to the preferred colour and is level with the other one. Whether a wine is sweet comes from words on its line ("Demi-Sec", "Trocken"), then the taste profile of its grape, style or type; no sign of sweetness counts as dry. Wines still level all show "Top pick".

## What the answers produce

A `TastePrior`, stored per user:

```ts
interface TastePrior {
  version: 1
  /** Preferred point on each axis, 0–100, matching TasteProfile. */
  target: TasteProfile
  /** How far from target before enjoyment drops. Wider for "Not sure" answers. */
  tolerance: Partial<Record<keyof TasteProfile, number>>
  /** Liking by type on the 0–10 scale; missing means neutral. */
  types: Partial<Record<WineType, number>>
  /** Liking by grape on the 0–10 scale, from step 8. Keys match VARIETALS keywords. */
  grapes: Record<string, number>
  /** 0 = sticks to favourites, 1 = always explores. */
  adventure: number
  /** Optional price ranges, for later use in menu sorting and insights. */
  spend?: { glass?: [number, number]; bottle?: [number, number] }
  answers: Record<string, string | string[]>
  completedAt: number
}
```

Suggested mappings (to tune once there's test data):

| Answer | Effect |
|---|---|
| Sweetness dry / dry but fruity / a touch / sweet | sweetness target 5 / 15 / 40 / 70 |
| Feel zesty / fresh / smooth | acidity target 85 / 62 / 40 |
| Coffee or tea black / splash / sweet | tannin target 75 / 55 / 35 (no effect on sweetness) |
| Milk skim / whole / cream | body target 30 / 55 / 80 |
| Bubbles love / sometimes / rarely | fizz target 85 / 60 / 20; Sparkling type 8 / 6.5 / 4.5 |
| Type picked in step 2 | that type 7.5; types not picked 5.5 |
| Grape love / fine / not for me | that grape 8.5 / 6.5 / 3.5 |
| Not sure | axis left at the type default from `TYPE_PROFILES`, tolerance widened |

## How the prior is used

**Fit score.** To score a wine from the prior alone, look up its taste profile with `lookupTaste` (`src/tasteData.ts`), measure how far each axis is from `target`, scaled by `tolerance`, and turn that into a score out of 10. Average it with the type liking. A grape answer from step 8 replaces the axis calculation for that grape, because the person told us directly.

**Predicted score.** In `predictScore`, add the prior as a weak signal worth about 2 wines of evidence, the same weight as the existing overall-average prior. Real ratings for the same grape, region or winery outweigh it quickly. With a prior, show predictions from 0 rated wines instead of 3, with confidence `low` and a basis such as "your taste quiz".

**Menu scan.** In `matchParsedMenuWines`, when a wine has no grape or type match in the cellar, use the fit score instead of the flat 50, with a reason such as "Fits your taste for bold, dry reds". `adventure` decides how much a grape the person hasn't tried gains or loses. A wine with no grape is scored on its type alone (`menuScoreWords` in `src/lib/wishlist.ts`), and the card's likely score reads the same words (#537). A grape the person named counts only for a wine of its own type, so loving Pinot Noir says nothing about a Champagne.

**Fading out.** Once someone has rated about 10 wines, the prior has almost no effect, because real evidence outweighs it. No special handling is needed.

## Result screen

- A one-line taste summary built from the target, e.g. "Bold, dry reds with structure" or "Crisp, fresh whites and bubbles".
- The taste bars, reusing the existing taste profile display (`TasteProfile.tsx`).
- Three grapes to try: the closest matches in `VARIETAL_PROFILES` that the person didn't mark as tried.
- Next steps: *Scan a menu* and *Add your first wine*.
- Optional: a share card ("My wine taste: Bold & dry"), built on the existing share cards. It's cheap to make and spreads the app.

## Storage

- New column `profiles.taste_prior jsonb`, nullable. Only the owner can read or write it (row-level security), like the rest of the profile's private settings.
- Keep a copy in local storage so the quiz works before sign-in is finished and while offline.
- Store the raw `answers` alongside the derived prior, so the mappings can be retuned later without asking anyone to retake the quiz.
- The existing profile reset (`20261121_reset_profile_clears_cellar_and_points.sql`) should clear it too.

## Analytics

`taste_quiz_started`, `taste_quiz_step` (with step id), `taste_quiz_skipped` (with step), `taste_quiz_completed`, `taste_quiz_retaken`. After launch, compare menu-scan saves and conversion to Pro between people who took the quiz and people who skipped it.

## Files to build

- `src/lib/tasteQuiz.ts`: questions, answer-to-prior mapping, fit score, summary line. Pure functions, unit tested.
- `src/components/TasteQuiz.tsx`: the flow and result screen.
- `src/lib/predictScore.ts` and `src/menuMatch.ts`: accept an optional `TastePrior`.
- `src/App.tsx`: show the quiz on first run; add "Retake taste quiz" in settings.
- `supabase/migrations/<date>_taste_prior.sql`: the column, and the reset function update.
- Tests in `scripts/` alongside the existing ones.

## Decisions

1. **Skippable.** The quiz opens once, after sign-up, when nothing else is on screen. Skipping is remembered on the device. It can be taken or retaken from Settings → Taste quiz, or from the taste card on your profile.
2. **Free users see quiz-based predictions.** A predicted score that rests on the quiz (fewer than 3 rated wines) is open to everyone. Once the guess comes from the cellar, it is Pro, as before. Menu scan ranking and reasons use the quiz for free users too.
3. **Sharing at launch, as text.** The result screen has "Share my taste", which shares the summary line and a link. A designed image card can come later.
4. **Public.** The taste summary and bars show on your profile and on the profile friends see (`FriendCellarView`). The stored answers are readable by anyone who can view the profile, so they hold nothing more personal than the quiz itself.

## What changed from the sketch

- One spend question (a bottle), not two.
- Zinfandel replaces Rosé in the grape grid; rosé is covered by the first question.
- The summary leads with the most telling words: body, then dry or sweet, then crisp or soft, and "off-dry" only when nothing sharper is left.
- `private.reset_profile` does not clear the quiz. It resets progress (cellar, badges, points), and the quiz is a preference, like the theme.

## Revision, 2026-12-11: ask about sweetness directly

A dry-white drinker got a sweet-white profile. Sweet, milky coffee added 20 to sweetness and milk chocolate set it to 30, which came to 50, or "sweet". The fruit question also asked people to choose between lemon or grapefruit and peach or mango as a snack, and few people pick lemon.

What established quizzes do:

- Tim Hanni's Vinotype quiz (the source of the coffee question that Winc and Bright Cellars use) uses coffee and sweeteners to measure **taste sensitivity**: how much bitterness and intensity someone tolerates. It isn't meant to tell whether someone likes sweet wine.
- Wine Folly's "common palate" pairs sweet against dry directly (Coke against unsweetened iced tea) and warns that these proxies are imperfect.
- Beginner guides (Vivino, Dummies) warn that people mistake fruitiness for sweetness, so the two should be asked about separately.
- VinePair's palate quiz asks for the feel in plain words: "Something crisp and refreshing" or "Something rich and decadent".

So the quiz now asks about sweetness directly, with a "Dry but fruity" answer for people who confuse the two, and asks about acidity as a feel (zesty, fresh, smooth). Coffee stays, but now only for tannin. Chocolate is gone.

Saved priors are rebuilt from their raw answers when they load (`parseTastePrior`), so people who took the old quiz lose the sweetness that coffee and chocolate guessed at. They don't need to retake it. Their old fruit answer still counts for acidity until they retake.
