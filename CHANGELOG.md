# Changelog

## 0.2.1

Fixes for the Obsidian community directory review.

- The view is no longer detached when the plugin unloads, so a moved tab keeps its place after a reload.
- Command is now `Open view` (id `open-view`); the console diagnostics command was removed.
- Settings implement the declarative settings API, so they show up in the Obsidian settings search (1.13+). The classic settings page is kept for older versions, and the setting changes now always apply to the current settings object.
- Timers, animation frames and document access go through `window` and `activeDocument`, for popout window compatibility.
- DOM elements are created with Obsidian helpers; all `any` types are gone, with typed and validated brain mesh and intro assets.
- CSS: no `!important`, no `all:` resets, no `font-smooth`.
- `builtin-modules` replaced by `node:module` `builtinModules`; ESLint with `eslint-plugin-obsidianmd` added (`npm run lint`).
- Release workflow now publishes GitHub build provenance attestations.
- README documents exactly what the plugin accesses (read-only filesystem, `orca` CLI, no network).
- Manifest description reworded. No visual changes.

## 0.2.0

First public release.

- Three scenes with a morph between them: brain, galaxy and solar system.
- Agora panel: live items and working workers per bot, idle bots collapsed.
- Spotlight that cycles through live work.
- "Ver crescer" history replay from real creation dates.
- ASCII intro, 8-bit black interface, quality presets (auto, high, medium, low) and minimal or all labels.
- Live data from the `orca` CLI, with a file-history fallback from the bot folders when `orca` is unavailable.
- Requires Obsidian 1.7.2 or newer.
- `main.js` carries a readable banner with every third-party license.
- Background refresh pauses when the view is hidden or Obsidian loses window focus.
- Read-only: no network, no telemetry, nothing written to the vault or to Orca.
