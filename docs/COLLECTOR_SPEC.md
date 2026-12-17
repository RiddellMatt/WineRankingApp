# Bottles at home: spec for collectors

Status: spec only (2026-12-17). Not built. Build it after launch, if the data below says collectors matter.

## Why, and when to build it

Collectors (people with bottles at home, used to CellarTracker) can already import their history, rate, rank, export (Pro) and keep a wishlist. What they can't do is answer "what's in my rack, and what should I open?" Decanti's "cellar" is a tasting log, so the name promises more than it does for them.

**Build trigger.** The taste quiz's first question records `user_intent` (`docs/ANALYTICS.md`, dashboard 15). Build this when, after about 4 weeks of real users:

- `collection` is at least 20% of people who answered, **and**
- their week-4 retention is below the `remember` group's, or they make up an outsized share of `free_limit_reached` without buying.

If collectors are a small share and retain fine, put this off: the casual drinker is the bigger audience.

## Scope

**In (v1)**
1. How many bottles you have at home, per wine.
2. Opening a bottle from that count.
3. A drink-by window (from and until years).
4. A cellar filter, "At home", plus "Ready to drink" inside it.
5. Bottle counts and drink windows read from a CellarTracker cellar export.
6. Export (Pro) includes the new fields. Nothing to do: export writes the `Wine` objects as JSON.

**Out (later, if asked for)**
- Storage location (rack, bin, fridge).
- Bottle sizes (magnums, halves), purchase lots, value of the cellar.
- Reminders when a wine enters its window.
- Barcode scanning of bottles you own.

## Data model

Bottles at home are a count on the wine, **not a new status**. `status` stays `'tried' | 'wishlist'`. The app checks `status !== 'wishlist'` to mean "tried" in many places (ranking, badges, the free cap). A third status would be counted as tried everywhere that check is used.

| Wine has | Means |
|---|---|
| `status: 'wishlist'`, `bottlesAtHome: 0` | Want to try (today's wishlist) |
| `status: 'wishlist'`, `bottlesAtHome: 3` | Bought, not tasted yet |
| `status: 'tried'`, `bottlesAtHome: 0` | Tasted (today's cellar) |
| `status: 'tried'`, `bottlesAtHome: 2` | Tasted, and have more |

`src/types.ts`, on `Wine`:

```ts
/** Unopened bottles at home. 0 or missing means none. */
bottlesAtHome?: number
/** Drink-by window, in years. Either end may be missing. */
drinkFrom?: number | null
drinkUntil?: number | null
```

Migration on `public.wines`:

```sql
alter table public.wines
  add column if not exists bottles_at_home integer not null default 0
    check (bottles_at_home between 0 and 9999),
  add column if not exists drink_from smallint
    check (drink_from between 1900 and 2200),
  add column if not exists drink_until smallint
    check (drink_until between 1900 and 2200),
  add constraint wines_drink_window_order
    check (drink_from is null or drink_until is null or drink_from <= drink_until);
```

- **App side:** `wineToRow` and `wineFromRow` in `src/lib/wineDb.ts` map the new fields. `src/storage.ts` needs nothing: local saves are whole JSON objects.
- **Offline queue:** `lib/cellarSync.ts` queues whole wines, so the new fields go with them. Add a test that a queued save keeps `bottlesAtHome`.
- **`private.reset_profile`:** already deletes the account's wines, so nothing to change.

## Opening a bottle

This builds on what's there. Wine details already has "Had it again" (`handlePourAgain` in `App.tsx`), which adds a `pours` entry dated today and shows a toast.

- **A tried wine with bottles at home:** "Open a bottle" takes one off `bottlesAtHome` and adds a pour, in one save, and shows a toast like "Had it again" does ("Opened. 2 left at home."). The app has no undo toast and no way to remove a pour yet, so add one with this: an "Undo" on that toast that takes the pour off and puts the bottle back.
- **A wishlist wine with bottles at home:** "Open a bottle" takes one off and opens the existing wishlist-to-tried form (rate it, compare it, rank reveal). Cancelling the form puts the bottle back.
- **Already at 0:** "Had it again" works as today, and "Add bottles" sits next to it.
- **"How was it?" reminders** (`lib/howWasIt.ts`) fire for wishlist wines added for tonight. Don't schedule one just because bottles are at home: someone with 40 bottles must not get 40 reminders.

## UI

Stay inside `DESIGN.md`: existing tokens, type scale, chips and sheets. Render at 375×667 and 430×932 in the Red and White themes, per `CLAUDE.md`.

- **Wine form:** a "Bottles at home" stepper (− count +, 44pt targets) and two optional year fields, "Drink from" and "Until". Put them in the same group as price, not on the first screen of the form, so the quick add stays quick.
- **Wine card:** a small "3 at home" line, plus a window chip when one is set: "Drink now" inside the window, "From 2028" before it, "Past its window" after it. All neutral (`--text-dim` on `--surface`). `DESIGN.md` keeps status text grey, never gold or red, and has no warning colour. "Past its window" stands out by its wording, not by colour.
- **Cellar filter bar** (`components/CellarFilterBar.tsx`): an "At home" chip. Inside it, a "Ready to drink" toggle (now between from and until, or no window set) and a sort by "Drink until", soonest first.
- **Cellar summary:** "12 bottles at home" next to the existing stats, only when the count is above 0.
- **Empty state** for "At home": "No bottles at home yet. Add how many you have from any wine, or import your CellarTracker cellar."

## Import from CellarTracker

`lib/wineImport.ts` reads tasting history today: name, type, varietal, vintage, region, rating, date, place, notes, price. A CellarTracker **cellar** export (My Cellar → export, as opposed to tasting notes) also has columns for quantity and the drinking window. In the CellarTracker exports seen so far, they're `Quantity`, `BeginConsume` and `EndConsume`. Check them against a real file before building.

- Add aliases: `bottlesAtHome: ['quantity', 'qty', 'bottles', 'bottles at home']`, `drinkFrom: ['beginconsume', 'drink from', 'drink after']`, `drinkUntil: ['endconsume', 'drink until', 'drink by', 'drink before']`.
- A row with a quantity and no rating imports as `wishlist` with that many `bottlesAtHome`. Today, unrated rows are skipped and reported as `unrated`. Keep that for tasting-history files, where a row without a rating has nothing to import.
- A row with both a quantity and a rating imports as `tried` with the bottles. Two rows for the same wine (CellarTracker lists each lot separately) are added together.
- Fixtures: add a cellar export to `scripts/import-file.test.ts`, covering lots added together, the window read and unrated rows becoming wishlist.

## Free and Pro

This is the decision that most needs you. Today:

- **Tried wines:** 20 free. The database trigger `private.enforce_free_cellar_cap` enforces it.
- **Wishlist:** 5 free (`FREE_WISHLIST_LIMIT`), checked **only in the app**. There's no database trigger.

Bought-but-untasted wines are wishlist wines in this model. A collector importing 60 bottles would hit the 5-spot wishlist cap at once.

**Recommendation:** bottles at home is a Pro feature, with a taste for free users.

- Free users can set `bottlesAtHome` on up to 5 wines. Wines that are only wishlist (no bottles at home) keep their own 5 spots, so the casual wishlist doesn't shrink.
- An import with more than that brings everything in, and holds back the bottle counts past 5 wines. It uses the same pattern as tried wines over the cap (`winesWithinFreeCellar`, held-back wines), and the paywall copy reads "Track every bottle you own".
- Add a database check like the tried-wine trigger, so the limit can't be passed by calling the API directly. Add a test that keeps it in step with the config, like `scripts/free-cellar-cap.test.ts`.
- **Paywall:** a new `paywallCopy` source, `bottles_at_home`, leading with "Track every bottle you own, with drink-by windows".

Collectors are the most likely to pay of the user types, so putting this behind Pro is reasonable. Hiding the feature entirely would be the mistake: free users should see the stepper and use it a few times.

## Analytics

Add to `docs/ANALYTICS.md`:

- `bottles_at_home_set`, props `count` (after) and `source` (`form`, `import`).
- `bottle_opened`, props `from` (`tried`, `wishlist`) and `left` (bottles left after).
- `wine_added` gets `at_home: boolean`.
- **Dashboard:** among `user_intent = collection`, the share who set bottles at home within 7 days, and their retention compared with before the release.

## Done when

- Fields saved on web and native, offline included, and round-tripped by the export.
- Opening a bottle takes one off and adds a pour, or goes through the wishlist-to-tried form. Cancelling the form, or Undo on the toast, puts the bottle back.
- The "At home" filter, "Ready to drink" and the sort by drink-until work, with an empty state.
- A CellarTracker cellar file imports with lots added together and windows read.
- Free limits enforced in the app and the database, with paywall copy and held-back bottles.
- Tests: wine row mapping, sync queue, import fixtures, cap in step with config.
- Renders checked at both sizes in both themes. Phone checks added to `docs/OWNER_TODO.md`.

## Rough size

About 3 days:

| Work | Time |
|---|---|
| Data, migration, mapping and sync | half a day |
| Form, card, filter, summary | 1 day |
| Opening a bottle | half a day |
| Import | half a day |
| Free cap, paywall and tests | half a day |
