# AGENTS.md — B-log Subapp Specification & Developer Guide

**B-log** is an offline boulder logbook that runs inside App². The user loads their gym's
floor plan, defines the gym's own grades (colours or numbers), and logs each boulder by tapping the wall where
it was. It answers "how many reds and blues did I climb today, and where?" and shows progress
over weeks and months.

> Platform contract (bridge API, limits, packaging, GitHub updates): [`PACKAGING.md`](./PACKAGING.md).
> It is copied from the App² starter template; refresh it from the host repository rather than editing it.

---

## 1. Features & workflows

- **Start tab**: Climb once a gym is loaded; a fresh install (no walls and no outline,
  `store.hasGym()` false) opens on **Setup**, where the gym is added.
- **Android Back** (`js/back.js`) goes one step at a time and ends on Climb; a further Back closes the app: an open
  dialog, then the selected pin or new route, the open wall, a Setup sub-page, then the other tab. Before a gym is
  added, Setup is the start screen, so Back closes the app there. Nothing else may push or pop history.
- **Climb** (default tab once a gym is loaded) fills the screen: day button, colour palette
  and the map, which takes the remaining height.
  - A **route** is one boulder on a wall. It **stays on the map** from the day it was first logged
    until it is marked gone, and collects an entry (flash, sent or tried) each time it is logged.
    **Flash is only the first time.** Every send is a top, also on the same day (*✓ Again* /
    *Sent again*). A send after a try on the same day turns that entry into the top.
  - The palette shows each difficulty colour with the number of tops of it logged on the
    shown day, plus **No rating** when an unrated boulder was topped. It only shows counts; nothing in it can be selected.
  - **Hold colour is required, difficulty is optional** (a new boulder may have no rating yet) and never
    preselected, so a wrong rating is not saved by accident. Holds come first in the sheets and in route
    names ("Blue holds · Red", "Blue holds · No rating"). Boulders logged before holds were required may
    have none; they stay valid and can be logged again.
  - **No filters.** Once something is logged on the shown day, routes not logged that day are
    **faded** (a number only when all of its routes are) over a solid backing, so the wall never
    shows through. Before the first log nothing is faded.
  - **Day button**: a calendar icon on today (no "Today" label); a past day shows its date and
    ‹ ›. It opens the day sheet: choose the day, and the summary (flash / sent / tried per colour
    and total tops).
  - **Map**: pan, pinch or wheel to zoom. Zooms the app makes itself (selecting, a number, a wall,
    going back, Whole gym) are animated, unless the system asks for reduced motion. A **Whole gym** button at the bottom of the map fits
    everything; it shows only when part of the gym is off screen, and not while placing a pin.
    Wall labels keep their size on screen at **every zoom**. Pins and numbers grow as the map
    zooms in, up to 1.6× (`pinScale()` in `map.js`), slower than the map itself. Only pins that
    would overlap (closer than 20 px, growing with them) merge into a **number**, so zooming in
    only ever splits them. A wall
    label that would be covered steps aside (`freeSpot()` in `geometry.js`).
  - **Side by side**: two routes are never on top of each other. On screen, routes on one wall are
    spread along it at least 0.5 grid units apart (`spread()` in `geometry.js`), never away from
    the wall, so zooming in always splits a number. Saved `x`/`y` are not changed by this.
  - Pins: centre = hold colour (split for two colours, empty if none recorded), ring = difficulty colour (grey without a rating). Solid ring =
    sent, **⚡ badge** = flash, dashed ring = tried. Routes topped before the shown day are drawn
    smaller.
  - **Number grades** (a gym that marks boulders 1–9, say): palette and sheets show neutral circles with
    the number, and a pin is the hold colour with the number on it inside a **thin neutral ring** (a hairline: its colour says nothing); result shapes
    are the same. Without a rating the ring is grey with no number, and the palette shows **–**. A number of merged pins then reads **×3**, so it is never taken for a grade.
  - **Font grades** (6A+) look and behave like number grades everywhere, with the grade as the text.
  - **Tapping**: near a pin selects its route. Near a number zooms in until it splits, for a second
    tap on the wanted pin (routes no zoom can split are listed with **Sent / Tried** and **+ New
    route here**). On empty wall it starts a new route; far from any wall only shows a hint. A **wall
    label** zooms onto that wall and lists its routes; the palette makes room while it is open.
  - **Selected route** (also from the wall list): the map zooms in, the pin is highlighted and centred
    above the route sheet, which does not block the map. **✕**, Android Back, logging, removing or a
    tap anywhere but that pin (another pin too: no switching in one tap) return to the view from
    before the first tap, a number's included. Panning and pinching keep the selection. **Drag the
    pin** to move the route (a second finger cancels the drag): saved on release, with **Undo** in the sheet.
  - **New route**: the map zooms onto the spot above a sheet that does not block it. Drag the pin or
    tap a wall to place it, choose the hold colour, optionally the difficulty (tap again to clear; colours have their name below) and
    **Flash / Sent / Tried**, which saves and shows an Undo toast. The three are disabled until a hold colour is picked.
  - **Route sheet**: its history, **Sent it / Sent again** and **Tried** for the shown day, **Edit**
    (holds, difficulty, each day's outcome, delete an entry) and **Remove**, which asks why: **It's off the wall** (today only; leaves the map, history is
    kept) or **I logged it by mistake** (deletes the route with its entries), each with Undo. Back or **Keep it**
    returns to the route sheet. A second route right next to a pin is added on free wall and dragged over.
  - **Wall reset** (today only, from the open wall): its routes are preselected as gone, except those logged today; untick
    any that stayed up. History is kept and Undo is offered. A wall whose logged routes are all gone
    shows **NEW** on its label.
  - `‹ ›` and the date picker change the day (never into the future) and show the routes that were
    on the wall then, including whatever was logged that day. Logging applies to the shown day.
    Reopening the app on a later day rolls over to the new today if the user was on today.
  - The floor, zones and walls are drawn **neutral** (grey walls, outlined code pills): colour on
    the map only ever means a logged boulder, so a red pin never disappears on a red wall. Wall
    `color` values in layout files are kept but not drawn. Zones differ by tone and border only:
    mats darker solid, walking plain floor, areas outlined boxes with their label, 2nd floor the
    only dashed outline (zone `color` values are not drawn either). The open wall uses the accent.
  - A pin is drawn on its wall's **current** shape (a reshaped wall in a new layout revision).
- **Progress**: difficulties are **never mixed across gyms**, because they are not comparable. With two or more
  tracked gyms, tabs choose **All gyms** (the default) or one gym; with one, its page is shown without tabs.
  - **All gyms**: frequency, sessions, tops and flash rate over all of them, tops per period stacked **by gym**, and
    two cards that compare gyms by relative difficulty (`js/levels.js`). Both place a grade on its own gym's
    scale from easiest to hardest (`gradeLevel()` in `stats.js`), assuming the middle of one gym is about the
    middle of another, and say that this is a rough guide: **Grades side by side** (a column per gym, equally tall)
    and **Your level over time** (median top and range per period). Unrated tops are left out of these two only.
  - **One gym**: everything below, for that gym alone, including hardest top and tops by colour.
  - **Untracked gyms** (Setup → Tracked gyms) are left out of all of it, and named in a note at the bottom.

  **How often you climb** comes first and ignores the Weeks / Months switch: climbing days (any
  logged boulder, tries included) of the last 7 days, today included, as dots showing that day's tops (dashed =
  tries only; tap one for tops per colour), then days per week for the last 12 weeks (Monday start) with the
  average of the finished weeks since the first log. No goal, streak or reminder, and no figure of zero days.
  Below it, Weeks (last 12, Monday start) or Months (last 12). Tiles compare the range with
  the 12 periods before it: sessions (days with any logged boulder) and tops with a ▲/▼ change,
  flash rate (flashes ÷ first-time tops, i.e. the first top of each route, with both counts),
  and hardest colour topped (by grade order, unrated boulders ignored, with the previous range's when it differs). A stacked bar chart of tops per period, coloured by
  grade, with whole-number axis ticks, a legend, tap-for-details and a table view. **Tops by
  colour**: one bar per colour (hardest first), bar length = tops, solid part = flashes. Unrated boulders
  count everywhere as **No rating** (`NO_GRADE` in `stats.js`, listed after the easiest).
- **Setup** is a list of rows that open sub-pages (‹ Setup goes back; the Setup tab always opens
  the list). Groups: **Your gym** (things that belong to one gym), **All gyms**, **App**.
  - **No gym loaded** (fresh install): "Your gym" is a single **+ Add your gym** card, and the
    gym's own rows are hidden. It opens the **Add a gym** sheet: each built-in gym with a map
    thumbnail, wall and colour counts and **Add**; a greyed "More gyms coming soon" row; and
    **Upload layout file**. The Climb empty state's **Add your gym** button opens the same sheet.
    Adding loads the layout like any other load (toast with Undo). There is no in-app map drawing,
    so nothing here asks the user to design a map.
  - **Your gym** card (once loaded): the gym name, editable in place (up to 60 characters), with
    the wall and colour counts; a map thumbnail (turned on its side when the gym is taller than
    wide) that opens **Map & walls**, a read-only map with the zone key and the wall legend
    (code + name); the **layout update** banner when there is one; and rows:
    - **Difficulty** (the row shows the colours easy → hard, left to right, "Numbers 1–9" or "Font 4–8A+"): a
      **Colours / Numbers / Font** switch. Numbers and Font only ask for the hardest grade (− / +, up to 20, or 8A+; one with
      logged boulders cannot be removed). Switching keeps the other list, so logged boulders keep the
      grade they were logged with, and switching back restores it. Only grades of the gym's own style can
      be picked for a boulder; those of the other style remain in the gym's history and rank as easier.
      Progress charts numbers in shades of the accent (stronger = harder) under "Tops by grade".
      Colours are stored
      easiest → hardest, shown hardest on top with a Hard ↑ / Easy ↓ scale. Each row has a name,
      a colour and a ⠿ handle: drag to reorder (or focus the handle and use ↑ ↓ keys). Layouts can
      optionally include their own `grades` (easiest → hardest), which are applied on load while
      reusing matching IDs and keeping any unlisted grades that have boulders logged at the same gym.
    - **Change gym**: **Built-in gyms** (the one in use shows "✓ In use", or **Update**
      when a newer revision exists; others **Load**), and **Upload / Save file / Share** for layout
      files. Maps are designed externally (e.g. with AI) as JSON layout files rather than drawn
      in-app. A B-log `gym.json` is accepted as an upload too. Share is hidden where
      `share.available` is false; Save falls back to a browser download in previews.
  - **All gyms → Hold colours** (the row shows the colours): starts with 12 common hold colours,
    which must be easy to tell apart (when a default changes, `refreshHolds` in `store.js` updates saved lists);
    rename, recolour, drag to reorder, add or remove. The order is the order of the swatches in
    the sheet. A **+** beside a colour adds a **two-colour copy** below it (white or black as the
    second colour, both changeable; the name follows the second colour until renamed). The plain
    colour stays, so logged routes don't change. Its dot and pin centre are split diagonally.
    Hold colours are an input method, the same at every gym, so they are stored in
    `settings.json`, **never in a gym file or layout**; loading a gym never changes them.
  - **All gyms → Tracked gyms** (shown with two or more gyms, or one that is off): a switch per gym for whether it
    counts in Progress (`settings.untracked`). Nothing is deleted; Climb is not affected.
  - **App → App settings**: Appearance System / Light / Dark (`settings.theme`).
  - A difficulty or hold colour used by logged boulders cannot be deleted; it can be renamed or
    recoloured.
  - **Loading a layout** (upload, built-in Load or Update) replaces the name, grid, outline, zones
    and walls, with Undo until a boulder is logged on a new wall. When the layout is a new version
    of the **same gym** (same built-in `id`, else same name), walls are matched by `code` (else
    name): a matched wall keeps its id and history and just takes the new shape (**reshaped**);
    a new code is a **new wall** (`addedOn` = today once the gym has retired walls); a missing code
    is **removed** (retired if it has logged boulders, dropped otherwise). A different gym never
    matches walls: the old walls are retired if anything was logged there, and the old gym's name, grades and floor plan move to `gym.pastGyms`.
    It keeps **all** its walls (an update of the same gym only those with boulders), and loading it again brings
    them back with the boulders still on them.
  - **Layout updates**: built-in gyms carry a permanent `id` and a `revision`. Loading one stores
    `gym.source = { id, revision }`. When `js/gyms.js` ships a higher revision, Setup shows
    "New <gym> layout · n new walls · n reshaped · n removed" with **Update**, and the Setup tab
    gets a dot. A gym loaded before revisions existed (no `source`) is matched by name and offered
    the update once. A renamed built-in gym lists its old names in `formerNames`, so a gym loaded
    under an old name still matches (walls keep their history); the rename itself reaches existing
    installs through a revision bump.
  - Built-in gyms so far: **RockTown Kaiserslautern** (`id: rocktown`, formerly "Rocktown") and
    **Boulder Monkeys Wien** (`id: boulder-monkeys`, Font grades 4–8A+; numbers 1–9 before revision 3, which also turned the map upside down).

Terminology: a **route** is a boulder on the wall; a **send** is one stored entry on it. A **top**
is a completed climb (`flash` or `sent`); **every one counts**, repeats of a route too. `tried` is
an attempt without a top. Tries count towards sessions but not tops.

**Wall history** (walls, not routes): the Climb map for a day shows the walls that stood on that day
(`addedOn` ≤ day < `removedOn`, both optional) plus any wall with a boulder logged that day, and
widens the grid if an older layout reaches past the current one. A past day is drawn on the **floor plan of the gym
climbed at**. A day at several gyms (today also after loading another one) has **gym tabs** above the palette; map, walls
and counts only ever show one gym (`store.gymsOn()`, `gymPlan()`). The default is the current gym today, else the last climbed at. `addedOn` is only set once the
gym has retired walls, so a first setup can still log earlier days.

Out of scope for now (agreed with the owner, may come later): several gyms loaded at once (there is one
current gym; earlier ones only keep their history), a background image of
the gym's own plan, attempt counts, notes, per-wall statistics, background image for the map.

---

## 2. Architecture

Vanilla ES modules, no build step. Dependencies point one way: screens → `store` → `bridge`.
Pure logic lives in `geometry.js` and `stats.js` so it can be unit tested in Node.

| File | Responsibility |
| :--- | :--- |
| `index.html` | Shell: three panes (`#pane-climb`, `#pane-progress`, `#pane-setup` with `#setup-home` list and `#setup-page` sub-pages), the log/edit `<dialog id="sheet">`, the add-a-gym `<dialog id="gym-sheet">`, toast, floating tab bar in LingoMage's style (inline solid SVG icons; `--tabbar-h` is the height it covers; hidden while typing via `body.kb`). |
| `css/style.css` | Light/dark tokens (`prefers-color-scheme`, overridden by `:root[data-theme]`), `--sa-*` safe-area tokens, map, sheet, setup, chart styles. |
| `js/app.js` | Entry point: loads the store, applies the theme, shows the damaged-file banner, tab switching, day rollover on `visibilitychange`. |
| `js/back.js` | Android Back: the one history entry kept while the app is away from its start screen. |
| `js/climb.js` | Climb screen: day button and sheet, palette, open wall, tap handling, route and crowd sheets, placing and moving pins, wall reset. |
| `js/setup.js` | Setup screen: "Add your gym" card and picker sheet when no gym is loaded, row list and sub-pages, layout load/upload/save/share and updates, drag-to-reorder colour lists, app settings. |
| `js/updates.js` | The app's own update banner and sheet, identical to the starter template's. |
| `js/backup.js` | The app's own Backup & restore bottom sheet and restore confirmation over the host's file pickers, copied from the starter template. |
| `js/progress.js` | Progress screen: climbing frequency card, comparison tiles, SVG stacked bar chart, legend, details, table, tops by colour. |
| `js/levels.js` | Progress cards comparing gyms by relative difficulty: grades side by side, level over time. Receives data; never reads the store. |
| `js/map.js` | SVG renderer in grid units (`viewBox`): static map (Setup) or zoomable map with pan, pinch, number clusters and hit test (Climb); pin icon, static gym thumbnail (`mapThumb`). Receives data; never reads the store. |
| `js/geometry.js` | Pure: snap to wall/grid, distance along a wall, side-by-side spread, clustering, the zoom that splits a number, polyline midpoint, wall extent. |
| `js/stats.js` | Pure: routes on the wall for a day, per-grade counts, week/month buckets, summary, climbing frequency, chart axis scale, local date helpers. |
| `js/dom.js` | `$`, `h()` element builder (text via `textContent`), toast, `attempt()` error wrapper, named swatch, `applyTheme()`. |
| `js/gyms.js` | Built-in gym layouts (plain layout-file objects with `id` and `revision`) listed in Setup; `store.js` also uses them to recognise the walls of older files. |
| `js/store.js` | Loads/validates/saves `data/*.json`. The only module that calls `bridge.js`. |
| `js/bridge.js` | App² bridge wrapper, copied from the starter template. Do not edit except to refresh it from the host. |

### Map coordinates

Everything on the map is in **grid units**: the floor spans `0..cols` × `0..rows`, wall corners
are integer grid points, and a send's `x`/`y` is the snapped point on its wall (rounded to 0.01).
Rendering scales the SVG `viewBox` to the screen width, so data never depends on screen size.

---

## 3. Data schema (`data/`)

All records and settings are plain JSON files. Missing files load defaults and are only written
on the first change. A file that exists but cannot be read, parsed or validated is listed in the damaged
banner and **never overwritten** (every write to it throws) until the user fixes or deletes it.
Every mutation builds the next state, writes it, and publishes it only if the write returned
`true`.

### `data/gym.json`
```json
{
  "version": 1,
  "name": "Rocktown",
  "cols": 12,
  "rows": 16,
  "outline": [[0, 0], [12, 0], [12, 16], [0, 16]],
  "walls": [{ "id": "w_…", "name": "Slab", "points": [[1, 1], [7, 1]],
               "addedOn": "2026-11-24", "removedOn": "2026-12-01" }],
  "grades": [{ "id": "g_red", "name": "Red", "color": "#ef4444" }],
  "source": { "id": "rocktown", "revision": 1 }
}
```
**Which gym a boulder belongs to** follows from its wall: a wall of an earlier gym has that gym's `gymId`, a wall
without one is the current gym's (`gym.id`: the built-in id or a generated one). `pastGyms` (optional) holds
`{ id, name, source, gradeStyle, grades, plan, allWalls }` (`allWalls`: false or absent before 0.17.3, when walls
without boulders were dropped; load adds a built-in gym's again, `completeWalls()`, in memory until the gym changes or a boulder is logged on one; `plan` = `{ cols, rows, outline, zones }`, absent before 0.17.1) for each earlier gym with logged boulders. Read grades through
`store.gradeOf(send)`, `gradeList(gymId)` and `allGrades(gymId)`: two gyms may share a grade id. Files from before 0.17
have none of these; load works them out in memory (`assignGyms()`: built-in gyms by wall code, others together
as "Earlier gym") and the next change to the gym saves them.

`grades` order is the difficulty order, easiest first. A gym that grades with numbers has
`"gradeStyle": "number"` (absent = colours) and grades with a `"number"` (their `color` is never drawn);
A gym with Font grades has `"gradeStyle": "font"` (since 0.18; older versions report such a file as damaged) and grades
with `"font": true`, the grade as `name` and its rank in `FONT_GRADES` (`store.js`) as `number`. The list can hold all kinds (`gradeKind()`). Screens use `store.gradeList()` (to log with) and `store.allGrades()`
(history), not `gym.grades`. Hold colours are not part of the gym (see
`settings.json`); a gym file written before v0.8 may still contain `holds`, which load moves to
`settings.json` once (settings first, ids kept; if `settings.json` is damaged they stay in the
gym file until it can be written). Wall `addedOn`/`removedOn` are
optional local dates (see wall history). `outline` is optional (`null` or absent = none): a closed
polygon of grid points. `name` is the optional gym name (`null` or absent = none). `source` is
the built-in gym and revision the layout came from (`null` or absent = uploaded or older file). `color` is `#rrggbb`. IDs are stable and
never reused; names can change freely.

### `data/sends.json`
```json
[{ "id": "s_…", "date": "2026-11-24", "gradeId": "g_red", "holdId": "h_blue", "wallId": "w_…",
   "x": 3, "y": 1, "result": "flash", "createdAt": 1795551444043,
   "routeId": "s_…", "goneOn": "2026-12-01" }]
```
`date` is the **local** day (`YYYY-MM-DD`; never `toISOString()`, which is UTC). `result` is
`flash`, `sent` or `tried`. `gradeId` is `null` without a rating (since 0.15; older versions report such a file as
damaged). `holdId` is `null` or absent only in boulders logged before it was required.
`routeId` (optional) is the `id` of the route's first send; absent means this send is that route's
first, so files from before 0.10 load unchanged, each send as its own route. `goneOn` (optional) is
the day the route left the wall. A route's sends share `gradeId`, `holdId`, `wallId`, `x` and `y`:
recolouring, moving and marking gone write all of them at once (`updateRoutes`).

### Layout file (`b-log-layout.json`, not stored in `data/`)
```json
{ "format": "b-log-layout", "version": 1, "name": "Rocktown", "cols": 12, "rows": 16,
  "outline": [[0, 0], [12, 0], [12, 16], [0, 16]],
  "walls": [{ "name": "Slab", "points": [[1, 1], [7, 1]] }] }
```
Built-in layouts also carry `"id"` (permanent) and `"revision"` (integer ≥ 1), and optionally
`"formerNames"` (earlier names of the same gym, matched case-insensitively like the name). Walls may carry
`code` (up to 8 characters, the wall's identity across revisions), `color` and `labelPos`.
A gym that grades with numbers has `"gradeNumbers": 9` (the hardest, 1–20) instead of `grades`; one with Font grades
has `"gradeFont": "8A+"` (the hardest; the scale starts at 4). Loading a layout sets the gym's grade style, except that an update of
the same built-in gym keeps the one chosen in Setup. When the gym itself changed its grading, `"regraded": { "revision": 3, "from": "number" }`
moves installs from before that revision that still have the old style; logged boulders keep their old grade.
A layout whose walls are the old ones turned by 180° on the same grid turns the logged boulders with them (`isTurned()`); any other rotation would misplace them.
Validated on upload: grid 4–100, up to 200 walls (a file needs walls or an outline), 1–100 integer
points per wall inside the grid, an optional name (trimmed, up to 60 characters), an optional outline of 3–100 such points, files up to 1 MiB.

### `data/settings.json`
```json
{ "version": 1, "theme": "system", "untracked": ["rocktown"],
  "holds": [{ "id": "h_blue", "name": "Blue", "color": "#2563eb" }] }
```
`theme` is `system`, `light` or `dark` (anything else loads as `system`). `holds` are the
app-wide hold colours in swatch order (absent = the 12 defaults); a two-colour hold also has
`color2`; a send's `holdId` refers to them.
A `selectedGradeId` left by a version before 0.15 is ignored. An invalid `holds` list marks the file as damaged.

The repository copies of these files are the empty seeds shipped to new installs. Never commit
real climbing data.

---

## 4. Development

- Unit tests: `node --test tests/` (geometry, stats, routes, and the store against an in-memory fake
  bridge: persistence round trip, failed writes, damaged files, delete guards).
- Browser preview: copy the repo to a scratch folder and run `python3 dev_server.py` there, so
  test data never lands in the repository's `data/`.
- **Chimera** (standalone Android / iOS app): `chimera.json` configures it; the builder is in the
  App² repository (`./chimera/chimera validate ../b-log --platform android`). It ships
  `app2Update.seedDefaults` in place of the `data/` files, so keep them equal to those seeds.
  The APK is signed with this app’s own key (`BLOG_RELEASE_*`; on GitHub, the `CHIMERA_GITHUB_*` secrets), and installed copies accept updates only from that key. Tagging `v<version>` on a commit of `main` builds and attaches it, with App² at the repository variable `APP2_STABLE_SHA`.
- Keep `manifest.json` `files` and `app2Update.managedFiles` in sync with shipped files.
  `data/*.json` are `seedFiles` only (copied when absent, never replaced by an update).
- Bump `manifest.json` `version` for each release pushed to `main`; App² offers the update from
  GitHub (`javiercmh/b-log`, branch `main`). Semantic versioning: **minor** for a new feature,
  **patch** for a fix or polish with no new feature, **major** only for a change that breaks
  existing saved data (`data/*.json` files the app can no longer read as before); removing or
  reworking a rarely used option is not major. Docs-only or tooling-only changes don't bump.
- Chart colours are the gym's own difficulty colours (identity is fixed by the gym; shades of the accent for numbers), so the
  chart always pairs them with names: legend, tap details and the table view. Results are told
  apart by shape (⚡ badge = flash, solid ring = sent, dashed ring = tried), never by colour alone.
- UI language is English. No `alert()`/`confirm()`; use the toast and inline hints.
- **New files**: list every new file the app loads in `manifest.json`, under both `files` and `managedFiles`. App²
  installs nothing else, and one missing module keeps the whole app from starting (`tests/manifest.test.mjs` checks this).
- **Built-in gym changes**: bump the gym's `revision` in `js/gyms.js` whenever its layout changes,
  so installs offer the update. Never change a gym's `id`, and keep a wall's `code` when you
  reshape or rename it (a new code = a new wall; a dropped code = a removed wall).
- Keep the map neutral: never colour walls or zones by identity. Colour on the map is reserved
  for logged boulders (difficulty ring, hold centre).
- Colour dots use `--swatch-ring` so black stays visible on dark and white on light.
- UI changes: show the owner screenshots of the options first and build after they choose;
  take screenshots from a scratch copy (see Browser preview above).
