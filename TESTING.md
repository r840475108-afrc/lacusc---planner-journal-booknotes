# Testing lacusc

The tests use **Playwright Test**. They open the real app (`index.html`) in real browsers and use it the way a person would: tapping, typing, writing with a simulated Apple Pencil, resting a palm on the screen.

| Run in | Where |
|---|---|
| Chrome | everywhere |
| Safari's engine (WebKit), iPad and iPhone sizes | on a Mac, and on GitHub for every push |

## Running them

```
npm install
npx playwright install chromium webkit
npm test                 # everything
npm run test:chrome      # Chrome only (fastest)
npm run test:safari      # iPad + iPhone, Safari's engine
npm run report           # open the last report
npm run bench            # speed benchmark (see bench/README.md)
```

## What is covered

- **unit.spec.js**: single functions, called directly inside the app:
  - reading "Buy milk tomorrow 5pm" into a date, time, list and type
  - date maths and labels
  - the fast date formatter matching the browser's own
  - the per-day index
  - splitting handwriting into lines and cropping it
  - gentle screen updates matching a full rebuild
- **app.spec.js**:
  - every section and tab opens
  - adding, editing, ticking and deleting entries
  - Month and Week navigation without rebuilding
  - "Show more" in lists, and search
  - the version shown in Settings
  - keyboard and finger behaviour on calendar days
  - the day pop-up never covering the section bar
  - no broken pictures
- **saving.spec.js**:
  - the old save format upgrades automatically
  - changes survive a reload
  - deleting removes the saved entry
  - a tick writes one record, not the whole planner
- **ink.spec.js**:
  - Pencil strokes appear and are kept, including quick ones in a row
  - a resting palm never swallows a stroke, scrolls the page or presses buttons
  - handwritten tasks stay as handwriting and are sorted by what they say
  - day pop-up writing
  - the journal's handwritten page
- **sync.spec.js**: two devices syncing through a pretend GitHub. Covers entries, edits, deletions and handwriting arriving on the other device; both devices adding at once with nothing lost; the connection being remembered; public repositories and wrong tokens being refused; the token never appearing in synced data.
- **pictures.spec.js**: picture of the day upload and removal; a picture that can't load is replaced by one of the app's own.
- **liveupdate.spec.js**:
  - a newer version is downloaded and used next launch, keeping data
  - older or broken downloads are ignored
  - an update that crashes is thrown away automatically

Every test also fails automatically if the app throws an error. Tests run on a fixed day (Wednesday 16 Dec 2026) so dates never drift.

## How tests reach inside the app

The app's code is sealed inside one block. When a test sets `window.__LP_TEST__` before the page loads, the app hands a few functions to `window.__lpTest`. Normal users never have this set, so nothing changes for them.

## On GitHub

`.github/workflows/test-and-deploy.yml` runs every test on each push, in Chrome and in Safari's engine at iPad and iPhone sizes. **The site is only published if every test passes.** The installed apps take their live updates from that site, so a broken version never reaches the iPhone or iPad. Test reports are kept with each run under **Actions**.
