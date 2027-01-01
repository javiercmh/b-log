# B-log

A boulder logbook for Android 8 or later.
**[Download the latest release](https://github.com/javiercmh/b-log/releases/latest)**. Load your gym's map, set its colour
grades, and tap the wall where you just climbed to log it as a flash, a send or a try, with the
colour of its holds so you know which route it was.

- **Climb**: the routes you logged stay on the map until their wall is reset. Tap a wall to add one,
  pick its hold colour and, if it has a rating, its difficulty; tap a route to log it again. Pinch to zoom, or tap a wall's label to open it. The calendar button
  switches days and counts flashes, sends and tries per colour.
- **Progress**: how often you climb (the last 7 days and days per week), tops per week or month as a stacked chart by colour, sessions, flashes and your
  hardest colour. With several gyms, difficulties stay separate per gym, and an overview compares them by relative level. Gyms can be left out in Setup.
- **Setup**: add your gym from the built-in list (RockTown Kaiserslautern and Boulder Monkeys Wien so far), choose colours, numbers or Font grades (6A+) for its difficulty, or upload, save and share gym layout files. A fresh install opens here.
  When a built-in gym's map changes, B-log offers the update and keeps your walls and history.
  Drag to order your gym's difficulty colours and the hold colours (including two-colour holds), and pick light, dark or system
  appearance.

Everything stays on the phone in plain JSON files (`data/`), included in backups. Logging works
offline; the app uses the internet only to check for updates.

## Install

On your phone, open the [latest release](https://github.com/javiercmh/b-log/releases/latest),
download the file ending in `.apk` and open it. Android may ask you to allow installs from your
browser. Later versions install over it and keep your data.

B-log also runs in [App²](https://github.com/javiercmh/appapp), which lets you inspect and change its
code: **+ Import → GitHub**, then enter `javiercmh/b-log`. The two installs keep separate data.

## Development

See [AGENTS.md](AGENTS.md). Run the tests with `node --test tests/`.

A standalone app can be built from `chimera.json` with App²'s
[Chimera builder](https://github.com/javiercmh/appapp/blob/dev/docs/CHIMERA_ANDROID.md).

## License

MIT
