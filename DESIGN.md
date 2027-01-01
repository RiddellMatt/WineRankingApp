# Decanti design system

The rules the app's UI already follows. Read this before changing a screen, and keep new work inside it. The tokens live at the top of `src/index.css`.

## Platform

Decanti is an iPhone app first (React + Capacitor in a WKWebView). Android is second, and the website is a landing page only. Screens should feel native on iOS, not like a web page in a frame.

## Themes

- **Red** (`data-theme='classic'`): dark, wine palette. Light mode's counterpart.
- **White** (`data-theme='light'`): light, with terracotta highlights.
- **Automatic** is the default: White in light mode, Red in dark mode.

Use theme tokens, never hard-coded colours, so both themes work. Check every change in both.

Exported share cards (wine and year) are always the Red look, whatever the app's theme: the Red wordmark, Plus Jakarta Sans for names and titles, Inter for the rest (`src/lib/shareWineCard.ts`, `src/lib/yearInWineCard.ts`).

## Colour roles

| Token | Use |
|---|---|
| `--accent` | Actions and alerts: the main button, the Add tab, unread badges, the favourite heart, focus rings. One red button per screen. |
| `--selected-bg`, `--selected-border` | Selection. Neutral, so the red button stands out. |
| `--gold` | Rewards: Pro, levels, badges, passport, journeys, challenges, the year recap. Gold on Red, terracotta on White. |
| `--text`, `--text-dim`, `--text-faint` | Text, from primary to quiet. `--text-faint` still reaches 4.5:1 on cards. |
| `--type-red` … `--type-fortified` | The colour in the glass: dots and swatches on Stats, the ink of Passport stamps (`src/lib/wineTypeColor.ts`). |
| `--surface`, `--surface-hover`, `--border` | The few cards that remain (see Shape and spacing), and their raised or pressed state. `--border` is also the thin line between rows. There is no `--surface-2`. |

Status messages are neutral grey, never gold or red, so they don't read as errors.

The website (`public/site.css`) is the exception for gold: its text links are `--gold-soft` and underlined, because the accent red is too dark to read as text on its dark background. Its buttons still use `--accent`, and footer links stay dim (`--text-dim`). The home page is the exception to the dark ground: full-width bands in `--accent`, `--gold`, `--bg` and a pale pink, with its own three headline sizes (`--headline-*`) and cropped pictures of the real app, never drawn ones. Gold is a ground there, always with dark text.

Store screenshots are the exception for the accent: their captions stand in `--on-accent` on a solid band of the White theme's `--accent` (`docs/store/SCREENSHOTS.md`). No screen in the app uses a fill that large.

## Type

- Body font: Inter (`--font-body`). Display font: Plus Jakarta Sans (`--font-display`).
- Use the eleven-step scale `--fs-11` … `--fs-34`, modelled on the iOS text styles. Don't add new sizes. One exception: the score on a wine's details (`.wine-verdict-score`) is 60px (3.75rem), because it is what the sheet is about. It gives back part of its growth with `--text-growth`, and no other screen uses it.
- In the iOS app the root size follows the phone's text size (Dynamic Type), so size text in rem.
- Large text (up to 150%) never pushes a sheet's title or its buttons off the screen: the middle scrolls and the buttons stay pinned, with toasts above them. Let padding and gaps give way with `--text-growth`, which is 0 at the default size, and let rows wrap, rather than switching layout at a set size.
- Use uppercase only for small eyebrow labels, not for headings or buttons.

## Shape and spacing

- Card radius: `--radius` (14px). Pills and chips: 999px.
- **Crisp, not boxed (Matt, 2026-12-31).** Content sits on the page background, in full-strength text (`--text`), and size and spacing show what matters. Rows are separated by a thin line, not each put in a card. Keep a filled card for the one thing on the screen that matters most, or for something that has to stand apart from what's around it, such as a promo or a sheet. `--text-dim` and `--text-faint` are for supporting details, never the name or the score. Buttons aren't grey fills: red for the main one, `--text` on the page for the rest. Selection stays neutral (`--selected-bg`). Screens built before this change over as they are redesigned.
- Cards are flat: a surface colour and a 1px border. That goes for the few that remain. No glossy bevels, glows or decorative gradients. Gradients are kept only for the brand background, the metal rank medals, the story-style year recap and scroll-edge fades (a short fade to the surface colour at the edge of a scroll box, only while more content is below).
- **Stats sections sit on the page, not on cards.** Each opens with its finding as the heading; a card there means it can be tapped. Counts are columns, comparisons are distances from the person's average, and a figure resting on one wine is drawn hollow (`src/components/InsightsVisuals.tsx`).
- **The Add tab is one screen, a frame like a camera's** (`src/components/Viewfinder.tsx`, #1016). Label, Menu and Shelf under it each have a picture, a question and a button name. The picture is drawn, marked "Example", and never looks like a live camera; it gives way first when room is short, all of it if need be, so the camera button stays above the tab bar and clear of the offline message. The red button opens the camera, and Photos beside it a picture. On the free plan with no room for the wine the button shows a lock (on gold in Red) and goes to Pro, and the words say so; they always say what the next tap does (`src/lib/viewfinderCopy.ts`). With scan results or a failed scan below, the picture goes and the buttons stay. The frame is the tab's one filled card, and its soft glow in Red is the one gradient kept on a card.
- **The wine form sits on the sheet, in the person's order:** the wine, the score, what can wait. Thin lines part the three, and a box is only for something to type in or tap. After a label scan it stays at the top and shows the wine as read, beside the photo, which isn't kept; an unclear scan shows only the fields to check. When the score is below what shows, as at large text, "Score it" stands beside the save until there is one. A value that can't be saved opens its line and is said above the save. Optional parts are lines in "More details" that say what is in them (`src/components/FormRow.tsx`). Small labels here are in sentence case. A type already known shows alone, and a tap brings back all seven.
- **A wine's details open on the verdict, then the record** (`src/components/WineCard.tsx`, #1015). The name stays pinned. Under it: the winery, what the wine is in words ("Red Nebbiolo from Piedmont, Italy"), then the score with the label photo to its right. Without a photo, the rank, Taste and Value stand there instead, so there is never a gap. The note is body text with no heading. When, where, with whom and the price are lines with a label on the left, and a line with nothing to say is left out. With no note, "Write a note" and "Add a photo" open the form at that part. Tags are buttons only where a tap leads somewhere. The one red button is "Had it again", or "Rate it" on a wine never scored; Edit and Share beside it are icons with a word. Finding a bottle and Delete are the last lines. Only the sheet's body scrolls, never the layer behind it, as with every sheet that is pulled down to close.
- **A likely score is a hollow dot** on the score slider, as a typical profile is: a guess, not a score. The score is the largest thing on the form, and "Which did you like more?" comes only once there is one.
- **The Passport follows the same rule.** The closest journey, friends and places are rows on the page between thin lines, with a chevron where a row opens something. It has one object of its own: the stamps lie on a tinted page with fine printed lines, edge to edge. A stamp is inked in the colour of the first wine tried there (the `--type-*` tokens, moved toward `--text` until the words reach 4.5:1) and tilted a little; a key under the stamps says so. Its shape and tilt come from the order the countries were earned, so they stay put as others join. A journey is a ring with one part per wine it takes, filled in `--gold`, and a solid seal once finished; a small chevron says it opens. Parts of a whole are one bar in steps of `--gold`, with the counts under it (`src/components/PassportMarks.tsx`, `WinePassport.tsx`).
- **Social is rows too, and its own object is the score line** (`src/components/ScoreLine.tsx`, #1018). When two people scored the same bottle, both scores stand on one line from 0 to 10: the friend's picture, name and score above it, yours with "You" below, and a thick part between them for the distance. It needs a score from both, and wines that say enough to be one bottle; when it can't be told, nothing is compared. A name is never cut: at large text it has a line of its own. With one, the score leads the post in its own column. Only the widest gap in a friend's cellar gets the line; the other shared wines are short rows that say whose score is whose. Made-up scores (shown only to someone with no friends and nothing scored) have no picture, no "You" and no score colour, and say they are an example. A score stands beside a wine's name, never at the end of a friend's row, where it would read as a mark for the person.
- **A post is as loud as the friend liked the wine:** from 9 up, name and score are set larger; a saved wine, a wine without a score and a badge are quieter. Its actions are words in `--text`, with Share and Report behind "…" (`MoreMenu.tsx`), which keeps its place beside them. After three posts in a row by one friend the rest wait behind "Show 5 more from …", except what a notification can be about (a wine you are tagged in, a badge, a journey) and a wine the two of you scored a whole point or more apart. A run that was opened stays open. Once you have reacted, "Change" stands beside your reaction. A wine you have can still be saved.
- **A friend's cellar opens on their number one,** then where you two differ ("on their number one" when that is the only wine you share, so its name isn't said twice), then the list by score under the Cellar's own headings, and always ends with Want to try. Ranks there are plain numbers.

## Icons

- Line icons only, drawn on a 24px grid with a 1.75 stroke and round caps, in `currentColor`.
- UI icons: `src/components/icons/UiIcons.tsx`.
- Badge, challenge and journey icons: `src/components/icons/MilestoneGlyph.tsx`. The data files keep an emoji as the stored key (it's saved in activity rows), and this component draws it.
- No emoji as icons. The exceptions are content: country flags on passport stamps, and the feed reactions (🥂 🔥 👏).
- The heart means Favorite, in your own cellar. Saving a friend's wine to try is a bookmark (`IconBookmark`).
- Close buttons use `CloseButton` (a round disc). Back buttons use `BackButton` (a chevron plus the previous screen's name).

## Controls

- Every tap target is at least 44×44px. Small text links get an invisible 44px layer (`::after`): measure that layer, not the text, before calling a target too small.
- Sheets have a grabber, a `CloseButton`, and one sticky primary action within thumb reach. The grabber works: dragging it closes the sheet (see Navigation).
- A pinned footer never hides the top of its sheet. The Pro sheet's stays pinned only while the header, the whole title and any one line of the offer fit above it (offline, where the banner takes the room, the header and title are enough); at large text on a small phone the whole sheet scrolls, footer included, and the header with Close stays at the top. While the plans are below the screen then, a strip with a down chevron at the bottom edge goes to them. The strip paints only its own box, never the content below it. Its plan cards stack, Yearly first, when a price wouldn't fit on one line.
- **Provider sign-in buttons are the one exception to the theme tokens.** "Continue with Apple" and "Continue with Google" (`ProviderButton`) use the providers' own colours, logos and, for Google, font (Google Sans Medium), as their brand rules require. Apple is white on Red and black on White; Google is white with a grey edge on both. Use only the providers' own artwork (`src/assets/sign-in/README.md`), and only the titles "Continue with …" and "Sign in with …". Apple's logo file is always as tall as its button and never cropped or padded. Both buttons are as tall as "Continue with email"; where the longer title can't fit on one line, both take two.
- **A login that already has an account (save sheet):** its button reads "Sign in with …" and does not move; the explanation is neutral `.auth-info` text right above it, or right below where the sheet's title would hide it. Offline, the connection message stands in for it: one message at a time.
- The save sheet's grabber, Close and title stay pinned while the sheet scrolls.
- Destructive actions sit away from other actions and ask first (`askConfirm`).

## Motion

Same screens, but motion decides whether they feel cheap or finished. Use the tokens at the top of `src/index.css`:

- **Curves:** `--ease-out` (fast start, soft stop) for anything arriving or moving; `--ease-spring` (a small overshoot) for a control settling back after a press. Never `linear`, except for something that spins without end, like a loading ring.
- **Durations:** `--dur-fast` (150ms) for colour changes, fades and small menus; `--dur-base` (250ms) for sheets, dialogs and rows; `--dur-slow` (350ms) for larger one-off moments. Keep everyday motion at 150–300ms. Celebrations, such as the rank reveal, may run longer.
- **Press:** buttons, chips, tabs and filter controls shrink to `--press-scale` (0.96) while held and spring back. Whole-width cards shrink to `--press-scale-card` (0.98). Rows, in grouped settings and in a list of wines, only darken, as on iOS.
- **Lists:** rows arrive one after another, `--stagger-step` (35ms) apart, for the first eight rows only.
- **Origin:** things open from what was tapped. Menus grow out of their button, and bottom sheets slide up from the bottom edge. Centred dialogs fade in and rise a little.
- **Exit:** things leave the way they came, a little faster (`--dur-fast` to `--dur-base`). A sheet slides back down, a pushed page slides back out to the right, a dialog fades. Nothing just vanishes, except when switching tabs.
- **Reduced motion:** every animation and press scale is turned off under `prefers-reduced-motion`.

## Navigation

How screens move, modelled on iOS. See Motion for timings.

- **Tabs** (Cellar, Social, Add, Stats, More) switch instantly, with no slide.
- **Pushed pages** go one level deeper inside a tab: a settings page, a friend's cellar, the Passport from Profile. They slide in from the right over the current screen, which shifts a little to the left. Back and the page title share the nav bar (`BackButton` in the left slot). Back, or a swipe from the left edge, slides the page out to the right. The swipe follows the finger: let go early and the page springs back; past a third of the width, or with a flick, it goes back.
- **Sheets** are for a task or for one item: Add wine, wine details, the Pro sheet. They slide up from the bottom and cover most of the screen, with the screen behind still visible at the top. Drag the grabber or the top of the sheet down to close it: past a quarter of its height, or with a quick flick, it closes; otherwise it springs back. A sheet with unsaved input asks before a drag closes it. A tab tap closes the open sheet; when the Pro sheet was opened from the import, it closes only the Pro sheet, so the picked file isn't lost. If the sheet has unsaved text, it asks first. During a purchase or restore, a tab tap does nothing.
- **Full-screen sheets** are for flows of several steps that need the whole screen: the taste quiz, sign-in, the year recap. They have a nav bar with Back and Close, a progress indicator when there are steps, and a footer pinned within thumb reach.
- **Wine details** open as a sheet over the list from the tapped card, so the list keeps its place. Where the WebView has View Transitions (iOS 18+) the card grows into the sheet; otherwise the sheet slides up. Cards don't expand inside the list.

## Screen layout

- **One promo at a time.** Above a list, show at most one promo card: a limit reached, the year recap in season, the taste quiz, a guest save prompt. When several apply, the most urgent wins (a guest's unfinished email code first, because their wines aren't safe yet, then a limit, then anything time-limited, then the rest), and the others wait their turn. A short status line, such as "18 of 20 free wines used", doesn't count as a promo. One exception: on Profile the card that asks for a name shows together with the year recap entry, because it is account set-up and Profile can be the only way to the recap.
- **Content first.** At 375×667 the first item of a list shows without scrolling. At large text the cellar's tabs, limit banner and search give up padding and gaps with `--text-growth`, never text size, so the first line of the first wine's name still shows with the unsent line and the limit banner both up. The search bar also narrows its padding, gaps and order button, so a typed word such as "barolo" shows whole on one row. Each control there is 44px to tap at every text size. Where an enlarged tap area would reach the tabs, the tabs win.
- **A list of wines** is rows on the page, its text the same in Tried, Want to try and a friend's cellar (`WineRowText.tsx`): the full name with its vintage, never cut; the winery; the type's dot, grape and place. A fact that isn't known takes no room. The score is on the right with the heart under it (in a friend's cellar, your own score and Save), and in your own cellar the first three ranks wear a medal. What the whole list adds up to goes at its end.
- **Finding one in a long list.** Search, the order button and the current heading stay pinned while it scrolls. Every order and filter is in one sheet, each filter with how many wines it would leave, and applies at once. The filters that are on show as chips above the list, each a tap to take off. The search stays until the person clears it, and a filter until they take it off, with two exceptions: going to Want to try drops the price and tag filters, and "See N in …" drops every filter so the list shows the matches it counted, keeping the search. A cellar left with no wines starts clean. While either is on, the search box, the count and the chips show, on a short list too, and the box stays until they leave that list. When nothing matches, the message says which of the two is in the way, and each button that clears one of them keeps the other. Headings follow the order ("9 and up", "$50 to $99", "Added June 2026"), show how many wines they hold, and are left out when the list is short, they would be most of it, or they wouldn't be true (`src/lib/cellarBands.ts`).

## States

Design every state, not just the full one:

- **Empty:** one sentence and one main action (for example "Pick 3 wines you've loved"). Other ways in are plain rows under it.
- **Loading:** placeholder rows, never a blank page.
- **Error:** say what failed in plain words, with a way to retry. Use `showToast` or `showError` from `src/lib/feedback.ts`, never `window.alert`. Raw errors go to the console. A toast that explains something surprising, such as a different account opening, stays 15 seconds (`LONG_TOAST_MS`); every other one keeps the usual 4.5.
- **Undo:** a tap that changes the record without asking first, such as "Had it again", is said at once in a toast with **Undo** where OK would be. It stays 10 seconds (`ACTION_TOAST_MS`), and goes early with the wine's sheet (closed, removed, or left for the form), so it never stands over another wine; "Undone" goes the same way. A failed save for something else never replaces it. Undo takes back only what that tap added. A tap that hasn't been sent is dropped from the phone's queue. Otherwise the account is asked then and there: when it can't answer, refuses, or can't tell which entry was the tap's, nothing changes on screen and the message says so with the way out ("Couldn't undo that. You can take the date off in Edit, under Had it again."), for as long as the tap's own message. It goes with the sheet like the others, and one that comes after the sheet has gone names its wine. The screen and the message never disagree, and while an Undo runs a second tap of the same action, and Edit on that item, are refused with a line saying to try again in a moment.
- **Offer that waits:** when something arrived late and using it would change what the person is reading, nothing moves. A toast that stays (`.floating-offer`) sits above the tab bar and the ad, over the page and under sheets, with one text button. It takes no room above or between items; the page only gets room at its end. A tap in its first moments never counts as one on it. Toasts and the offline pill stand above it.
- **Offline:** a saved account always opens on its cellar, with one line above it ("You're offline. Showing the wines saved on this phone." or "Couldn't reach your account. …") and Try again; "Use another account" joins that line only after a minute of failed tries. Online, changes the account hasn't taken after a failed send get the same line ("2 changes haven't reached your account yet. They're saved on this phone.", or "2 changes are waiting for Pro to be linked. They're saved on this phone." when a missed purchase is all they wait for) with Try again; it never joins the offline line or pill, and goes by itself, without a toast, when the last one arrives. At large text it gives up padding so the first wine's name still shows. A failed save while online says "Decanti will try again"; "when you're back online" is only for when the phone or account is offline, and a wine that waits for a missed purchase says "It reaches your account once Pro is linked." instead. A screen only the server can fill says what a connection is needed for, never that it is empty, and an action that needs one answers with the toast "Connect to the internet to do this." With no saved copy, wines added since show without counts, limits, ranks or badges. One message at a time: where the page itself says there is no connection, the offline pill waits until a sheet covers that message (`src/lib/offlineSaid.ts`). Elsewhere the pill shows above the tab bar, and above the pinned footer of an open sheet; a footer too tall for that scrolls with the sheet while offline. Scroll areas, sheets included, end with room for it. On the welcome screen it sits at the bottom edge, under the buttons, and the logo shrinks to make room; a way in that needs a connection says so in grey, only after a tap, and the message goes by itself once the connection is back, leaving its room and the pill's. Neither the message nor what joins it moves the button that was tapped: it sits above the choices, and in an email form under the form's button, or above it when there is no room below (`src/lib/noticeRoom.ts`). When the server has answered for a minute but a saved account still can't be put back, "Use another account" shows with the message and asks first; with the guide open it moves to the top of the screen. A toast then shows at the top.
- **Long text and small screens:** check at 375×667 (iPhone SE) and 430×932 (Pro Max).

## Copy

- Use the product's words: cellar, log, rate, want to try, passport, journey.
- Use specific labels ("Add to cellar", "Save to try"), not "Submit" or "OK".
- Never show developer words such as "Supabase" or a raw error message to people using the app.
