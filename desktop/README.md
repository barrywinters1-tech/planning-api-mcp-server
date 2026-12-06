# Planner desktop

The planning app as a desktop program for Windows, macOS and Linux. It is the same app as the web version
(`web/standalone.html`) in an Electron window, with programmes kept as files on disk.

## What the desktop adds

- **Programmes on disk.** Every programme is a JSON file in the app's data folder (Help → Where programmes are
  kept), not browser storage, so size is limited by the disk.
- **.planner files.** File → Save as writes the programme to a `.planner` file you choose; every change after that
  is written to the same file as you work, so there is no unsaved state to lose. Double-clicking a `.planner`
  file opens it. A `.planner` file is the programme's JSON and can be emailed like any other file.
- **Open P6, Asta and MS Project files.** File → Open reads `.planner`, Primavera P6 XER and XML, and MS Project
  XML (which Asta Powerproject exports). Imports become programmes; Save as keeps them in your own folder.
- **Native menus and dialogs.** File, Edit, View, Programme and Help menus; Open and Save dialogs; recent files;
  exports and PDFs through a normal Save dialog. One copy of the app runs at a time.
- **Works offline.** No account, licence or network is needed: the scheduling engine runs inside the app.
  The Claude features (assistant, polish, Ask Claude) are off in the desktop until the hosted service exists.

## Run it from the source

```
cd desktop
npm install
npm start          # builds the app page from web/ and opens the window
```

`npm start` runs `node build-web.js`, which runs `python web/build_standalone.py` and copies the result to
`desktop/app/index.html`. Set `PYTHON` if your Python is not `python3` (or `python` on Windows).

## Build the installers

| Platform | Command | Output in `desktop/dist/` |
|---|---|---|
| Linux | `npm run dist:linux` | `Planner-<version>-linux-x86_64.AppImage` |
| Windows | `npm run dist:win` (on Windows) | `Planner-<version>-win-x64.exe` (installer) |
| macOS | `npm run dist:mac` (on a Mac) | `.dmg` and `.zip` for Apple silicon and Intel |

Windows and macOS installers are built on those systems. The GitHub Actions workflow
`.github/workflows/desktop.yml` does this on GitHub's Windows, macOS and Linux machines: start it from the
Actions tab (Desktop app → Run workflow) or push a tag such as `desktop-v0.1.0`, then download the installers
from the run's artifacts.

## Before selling it

- **Code signing.** The installers are unsigned. Windows shows "Windows protected your PC" (More info → Run
  anyway); macOS asks to confirm on first open (right-click → Open). A Windows code-signing certificate and an
  Apple Developer account with notarisation remove both.
- **App identity.** `build.appId` is the placeholder `local.planner.desktop`; set it to a reverse domain you own
  before the first public release, because changing it later makes the system treat it as a different app.
- **Updates.** Automatic updates need somewhere to publish releases; `build.publish` is off until then.
- **Licences.** No sign-in or licence check yet; that comes with the accounts service.

## Tests

The desktop is checked by driving the real app with Playwright's Electron support (start-up, programmes on disk,
Save as and autosave to the file, opening P6 files, exports, menus, restart, opening a file from the system).
The page itself is covered by the web app's checks and the Python suite.
