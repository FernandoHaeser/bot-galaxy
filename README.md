<div align="center">

# Bot Galaxy

**A live 3D map of your Orca bots, inside Obsidian.**

![Obsidian desktop only](https://img.shields.io/badge/Obsidian-desktop%20only-7c3aed)
![Version 0.2.1](https://img.shields.io/badge/version-0.2.1-blue)
![License MIT](https://img.shields.io/badge/license-MIT-green)

<img src="docs/screenshots/hero.gif" alt="Bot Galaxy morphing between the brain, galaxy and solar system views" width="720">

</div>

Bot Galaxy turns the work of your [Orca](https://orca.dev) bots into a living scene. Every bot is a color, every item, worker and memory fact is a point, and whatever is running right now glows. Pick the scene you like: an anatomical brain, a spiral galaxy or a solar system, and watch it morph from one to the other.

Orca is the AI bot app this plugin reads from ([orca.dev](https://orca.dev)). The plugin itself makes no network calls; it only runs the local `orca` command-line tool.

## Features

- **Three scenes with a morph.** Brain, galaxy and solar system share the same points. Switching animates every point to its new place.
- **Agora, the live panel.** Per bot, the items in `in_progress`, `needs_you` or `waiting` and the workers in `working` state. Bots without live work are collapsed into one line. A worker that is not `working` is never shown as live.
- **Spotlight.** Live work takes turns in the spotlight with a callout, so you can read what each bot is doing without clicking.
- **"Ver crescer" history replay.** Replays the displayed history from the real creation dates, with pause and skip. The displayed history is up to the 160 most recent non-live points per displayed bot plus all live items, with at most ten bots drawn (bots with live work first).
- **ASCII intro.** A short ASCII rendering of Michelangelo's *Creation of Adam* plays before the first view (can be turned off).
- **8-bit black interface.** Pixel fonts, pixel frames and a black background that sits well in any Obsidian theme.
- **Quality presets.** `auto`, `high`, `medium` and `low`. Auto estimates the render cost per frame and adapts.
- **Minimal or all labels.** Minimal highlights one thing at a time; all shows every bot name and callout.
- **Click for details.** Select any point to read its title, status, dates and "done means" text.

| Brain | Galaxy | Solar system |
| :---: | :---: | :---: |
| <img src="docs/screenshots/brain.png" alt="Brain view"> | <img src="docs/screenshots/galaxy.png" alt="Galaxy view"> | <img src="docs/screenshots/system.png" alt="Solar system view"> |

| Agora panel | All labels |
| :---: | :---: |
| <img src="docs/screenshots/agora.png" alt="Agora live panel" width="380"> | <img src="docs/screenshots/labels.png" alt="Brain with all labels"> |

The screenshots use synthetic demo data (bots named Leader, Builder, Reviewer and so on), not a real workspace.

> The interface text is currently in Portuguese (for example "Agora", "Ver crescer", "cérebro", "galáxia", "sistema"). Translations are not available yet.

## Requirements

- **Obsidian desktop** 1.7.2 or newer. The plugin is desktop only (`isDesktopOnly: true`) because it spawns a local process and reads local folders. Tested on macOS; Windows and Linux are untested.
- **[Orca](https://orca.dev) installed** ([download](https://orca.dev/download)). The `orca` CLI comes with the Orca app; verify it by running `orca bot list --json` in a terminal, which must print JSON. You also need **at least one bot**.
- **WebGL** available in Obsidian's window (it is, on any normal desktop setup).

What the plugin reads, and nothing else:

- `orca bot list --json`, `orca bot item list --bot <name> --all --json` and `orca bot work list --bot <name> --json`.
- The bot folders under `~/.orca/bots`: `<bot>/MEMORY.md`, `<bot>/memory/journal/*.md` and the name in `<bot>/bot.json`. It never follows symlinks that leave the folder.

It is **read-only**: it never writes to Orca or to your vault. The only file it writes is its own `data.json` settings file.

Obsidian is a GUI app and often does not inherit your shell `PATH`, so `orca` may work in your terminal and still not be found by the plugin. If that happens, set the full path to the executable in the plugin settings (run `which orca` in a terminal to find it) and press **Test connection**.

## Install

Bot Galaxy is not in the Obsidian community plugin store yet.

### Manual

1. Download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/FernandoHaeser/bot-galaxy/releases/latest).
2. Put them in `<your vault>/.obsidian/plugins/bot-galaxy/` (create the folder).
3. In Obsidian, open **Settings, Community plugins**, reload the list and enable **Bot Galaxy**.

### BRAT

1. Install the [BRAT](https://github.com/TfTHacker/obsidian42-brat) plugin and enable it.
2. Run the command **BRAT: Add a beta plugin for testing** and enter `FernandoHaeser/bot-galaxy`.
3. Enable **Bot Galaxy** in Community plugins.

## Usage

Open the command palette and run **Bot Galaxy: Open view** (or click the orbit icon in the ribbon). The view opens in its own tab.

| Control | What it does |
| --- | --- |
| Drag | Rotate the scene |
| Mouse wheel | Zoom in and out |
| Click a point | Select it and open its details card |
| Click a row in Agora | Fly to that item |
| Mode buttons (bottom) | Switch between brain, galaxy and solar system |
| `Ver crescer` | Start the history replay |
| `Esc` | Finish the replay, or close the details card |

### Settings

| Setting | Default | Notes |
| --- | --- | --- |
| Orca executable | empty | Empty uses `ORCA_CLI_COMMAND`, then `orca` on a `PATH` extended with `~/.local/bin`, `/opt/homebrew/bin` and `/usr/local/bin`. The **Test connection** button runs `orca bot list --json`. |
| Bots folder | `~/.orca/bots` | Where the file history is read from. |
| Refresh interval | `30` seconds | 10 to 60. Only runs while the view is visible and Obsidian is focused. |
| Show intro | on | Plays the ASCII intro before the first view. |
| Default mode | `brain` | `brain`, `galaxy` or `system`. |
| Labels | `minimal` | `minimal` or `all`. |
| Quality | `auto` | `auto`, `high`, `medium` or `low`. |
| Bot colors | automatic | One color picker per bot. |

Up to 10 bots are drawn. If you have more, bots with live work are ranked first, then the others by point count, and the rest are left out of the scene.

## What this plugin accesses

The Obsidian plugin scanner reports two capabilities, "Direct Filesystem Access" and "Shell Execution". Both are inherent to reading Orca data and are limited as follows.

| Capability | Node module | Exactly what it does |
| --- | --- | --- |
| Filesystem, read-only | `fs` | Reads `<bot>/bot.json`, `<bot>/MEMORY.md` and `<bot>/memory/journal/*.md` under the bots folder (default `~/.orca/bots`). Paths are resolved with `realpath` and anything that leaves the bots folder is ignored. It never writes, renames or deletes anything there. |
| Shell execution | `child_process` | Starts the `orca` command-line tool only, with fixed argument lists (`bot list --json`, `bot item list --bot <name> --all --json`, `bot work list --bot <name> --json`). It uses `spawn` without a shell, so nothing is interpolated into a command line. |
| Network | none | The plugin code makes no network calls and has no telemetry. |
| Vault | none | Nothing is read from or written to your vault. The only file written is the plugin's own `data.json` settings file. |

## Privacy and safety

- Runs only local commands: the `orca` CLI.
- **The plugin code makes no network calls**, uses no API keys and has no telemetry or analytics. The `orca` CLI is a separate program with its own behavior, which this plugin does not control.
- The plugin writes nothing to your vault and sends nothing to Orca except the read-only `list` commands. It only reads the files listed in [Requirements](#requirements).
- Item, worker and memory titles come from your bots and are shown as plain text (`textContent`), never as HTML.
- Everything is disposed when the view closes.

## Performance

- Auto quality estimates the render cost per frame (wall-clock time around the render plus a synchronous pixel read) and drops one level if frames take more than 11 ms. It goes back up after several minutes of headroom.
- The render loop stops when the tab is hidden or Obsidian loses focus and nothing is animating. Replay and camera flights stand still while suspended and resume on focus.
- Background refreshes (the `orca` calls) stop whenever the view is hidden or Obsidian loses window focus, and one refresh runs as soon as it is visible and focused again.
- If the scene is heavy on your machine, set Quality to `medium` or `low` and Labels to `minimal`.

## Troubleshooting

**The status line says `orca indisponível: mostrando só o histórico dos arquivos`** (live data unavailable). The plugin could not run `orca`. The view still opens with the history from the bot folders. Open the plugin settings, paste the full path from `which orca`, press **Test connection** and reopen the view.

**`Orca unavailable: ...` after Test connection.** The message contains the underlying error. Check that `orca bot list --json` works in a terminal, that Orca is installed and, if you use a custom location, that the path points to the executable and not a folder.

**"Nenhum bot encontrado" (no bots found).** Orca answered but returned no bots, and the bots folder is empty or wrong. Create a bot in Orca or fix the **Bots folder** setting.

**The view is blank, or says `WebGL indisponível nesta janela`.** WebGL is turned off or unsupported in this Obsidian window. Check that hardware acceleration is on in your system and restart Obsidian. On an old GPU, lower Quality.

**The scene stutters.** Set Quality to `medium` or `low`, or turn on Labels `minimal`. Close other heavy tabs.

**Nothing updates.** Live refresh pauses while the view is hidden or Obsidian is unfocused. Bring the Obsidian window and the tab to the front.

## Development

Requirements: Node 20 or newer (`.nvmrc` pins 20).

```sh
npm install
npm run lint
npm test
npm run build
npm run check:focus
```

- `npm run lint` runs ESLint with `eslint-plugin-obsidianmd` (the Obsidian plugin guidelines) and the type-checked `typescript-eslint` rules. It must report no errors and no warnings.
- `npm test` runs the unit tests (parsers, CLI client, model, scene input, replay, card rendering, loader) with a synthetic demo fixture of `orca` JSON in `tests/fixtures/demo/`.
- `npm run build` type-checks and produces `main.js`. The brain mesh, fonts and intro are inlined.
- `npm run check:focus` builds the browser harness and runs `harness/checks/focus.mjs` in a headed Chromium-based browser. It asserts that nothing renders and that the replay, camera flight and intro clocks stand still while the window is unfocused, and that everything resumes on focus. Set `BROWSER_PATH` to a Chrome, Chromium or Brave binary (default: Brave on macOS). It exits non-zero on any failed assertion or console error. The harness uses Obsidian's `app.css` from `/tmp/obs/app.css` when present.
- `npm run shots` regenerates the README screenshots and GIF from the demo fixture (needs Node 22, a Chromium-based browser, `ffmpeg` and ImageMagick).
- `harness/` is a standalone page that mounts the scene without Obsidian. `prototype/` holds the standalone prototype the scene was ported from.

Releases: pushing a tag builds the plugin and attaches `main.js`, `manifest.json` and `styles.css` to a GitHub release (`.github/workflows/release.yml`) together with GitHub build provenance attestations for the three files. Verify a download with `gh attestation verify main.js --repo FernandoHaeser/bot-galaxy`. The tag must be exactly the version, without a `v` prefix: for example, tag `0.2.1`. The workflow fails unless the tag equals `manifest.json` and `package.json` versions, matches `x.y.z`, and `versions.json` maps that version to `minAppVersion`.

`main.js` starts with a readable banner holding every third-party license (plugin MIT, three.js MIT, both OFL texts, brain mesh attribution), so the three release files are enough to install it legally.

## Credits

- Brain mesh: "Brain Model" by Nevit Dilmen, via [NIH 3D](https://3d.nih.gov/entries/3DPX-002739), licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Modified: decimated, rotated, curvature attribute added.
- Fonts: Press Start 2P and VT323, SIL Open Font License 1.1.
- Intro artwork: detail of *The Creation of Adam* by Michelangelo (public domain), converted to ASCII, via Wikimedia Commons.
- Rendering: [three.js](https://threejs.org) (MIT).

See [`NOTICE`](NOTICE) and `assets/LICENSE-*` for the full terms.

## Status

First public version: **0.2.0**. See the [changelog](CHANGELOG.md) and the [devlog](DEVLOG.md).

Known limits:

- Requires Obsidian 1.7.2 or newer. Tested only on macOS with Obsidian desktop. Windows and Linux are untested.
- Interface text is Portuguese only.
- Not in the community plugin store yet.
- At most 10 bots are drawn (bots with live work first), and the replay covers only the displayed history: up to the 160 most recent non-live points per displayed bot plus all live items. Older points and bots outside the ten are not replayed.
- Needs the `orca` CLI for live data; without it only the file history is shown.

## License

[MIT](LICENSE). Third-party material keeps its own license, listed in [`NOTICE`](NOTICE).
