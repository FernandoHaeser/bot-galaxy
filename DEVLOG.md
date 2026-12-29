# Devlog

How Bot Galaxy went from an idea to a published Obsidian plugin. Newest entry first.

## 2026-12-29: 0.2.1 passes the directory review

The Obsidian community directory scanned 0.2.1 and marked it completed. The scan still reports three warnings: `fs`, `child_process` and a promise at `src/settings.ts:198`.

The first two are inherent. The plugin reads the Orca bot folders from disk and runs the `orca` CLI to get live data, and both are documented in the README. The promise warning is reported by the scan and has not been triaged yet.

Learned: a review warning is not always a bug. Some describe what the plugin is for, so the honest answer is to document them, not to remove the feature.

## 2026-12-28: 0.2.1, fixing the review

0.2.0 failed the automated directory review, so 0.2.1 went out the same day. What changed:

- The view is no longer detached when the plugin unloads, so a moved tab keeps its place after a reload.
- The stylesheet lost every `!important`, `all:` reset and `font-smooth`, and a static value that was set from script (the layout tab count) moved into `styles.css`. Values computed at runtime, such as element position and size, the replay bar width and bot colors, are still set inline.
- ESLint with the Obsidian plugin rules was added (`npm run lint`) and brought to zero errors. All `any` types are gone, and the brain mesh and intro assets are typed and validated.
- The view uses its own document and window instead of the active ones, so it works in a popout window. After a popout migration the scene is rebuilt in the new window, and pending mount, intro and overlay work is cancelled on migration and dispose.
- Settings use the declarative settings API, with the classic page kept for older versions.
- The release workflow now publishes GitHub build provenance attestations, so a download can be verified with `gh attestation verify`.
- The README now states exactly what the plugin accesses: read-only filesystem, the `orca` CLI, no network.

Why: the review is automated and strict, and the popout case was a real bug, not only a lint rule. A scene created in one window breaks when the tab moves to another.

Learned: run the linter the store uses before submitting, not after. Most findings were cheap to fix once they were visible.

## 2026-12-28: 0.2.0, first public release

The prototype was ported to TypeScript with live data, reviewed in three rounds, and published under the MIT license with a clean history and a release carrying `main.js`, `manifest.json` and `styles.css`. The headline features:

- Three scenes with a morph between them: brain, galaxy and solar system.
- An "Agora" panel with live items and working workers per bot.
- A spotlight that cycles through live work.
- A history replay that rebuilds the scene from real creation dates.
- An ASCII intro, an 8-bit black interface, quality presets and minimal or all labels.
- A file-history fallback when `orca` is unavailable.

Review fixes made on the way: a worker counts as live only while it is working, rendering requires window focus, live items are exempt from the history limit, and bots with live work are chosen before bots with only history. A browser check (`npm run check:focus`) covers the focus rules.

Why: the port had to keep the look and still be a good citizen inside Obsidian. It stops rendering when hidden or unfocused and releases all GPU resources on close. Twenty open and close cycles returned geometries, textures and programs to zero.

Learned: a check that fails on the old bug is worth more than one that only passes on the new code. The focus check was proven to fail against the earlier behavior.

## 2026-12-28: performance and centering

The first prototype was slow when the GPU was shared with another app, and its frame times were already uncomfortably close to the 16.7 ms budget of a 60 fps display on a high-end laptop. Profiling showed the GPU was the limit, not the CPU or the page layout. The fixes:

- A custom bloom pass replaced the stock composer.
- The nebula renders at a fraction of the resolution.
- Particles dropped from 380k to 260k, with size and brightness compensation.
- Fewer flow iterations per particle.
- Idle throttling to 30 fps, and 15 fps without focus.
- A quality button with an auto mode that estimates the rendering cost per frame and steps down or up. The estimate is the wall-clock time around the render calls plus a synchronous one-pixel read, so it includes CPU submission and not only GPU work.

Measured with vsync on, a pixel ratio of 2 emulated at 1512x982, and frame deltas from the animation-frame callback, the 95th percentile frame time went from 14.5 to 7.8 ms in the brain scene, 14.0 to 7.7 ms in the galaxy, 13.9 to 7.6 ms in the solar system and 14.8 to 7.6 ms in the replay. The intro went from 15.3 to 13.9 ms, and the share of frames over 16.9 ms went from 4.8% to 0%. These runs were under budget before and after, so the gain is headroom, not a rescue. The real win showed with a second app competing for the GPU: the median frame went from about 20 ms to 6.9 ms (before, 52 to 88% of frames took over 16.9 ms), and the auto mode stepped down within about a second.

The scene was also centered on the free area beside the panel, using a bounding sphere of what is drawn and a camera view offset. Later the labels became minimal by default so the brain stays the hero of the screen.

Learned: measure per stage by turning pieces off. A stray background test instance contaminated one measurement, so check for leftovers before trusting a number. An animation-frame counter keeps counting while throttled rendering skips frames, so measure with throttling off.

## 2026-12-28: the cosmic, 8-bit redesign

The brain prototype was rejected as ugly, so the look was rebuilt as a procedural cosmic scene: GPU particles flowing through a brain shape, a raymarched nebula per bot, and filaments with pulses. It grew in steps, each one reviewed before the next:

- **Brain:** a real anatomical mesh (an NIH 3D model, CC BY 4.0, credited in the repo) replaced the hand-made shape. An offline script reduces it, and the runtime carves ridges and folds from its curvature.
- **Spiral galaxy:** a bright core and logarithmic arms, one per bot, with the inner part rotating faster than the outer.
- **Solar system:** the owner is the Sun and each bot is a planet. Items form a ring, and live work shows up as moons.
- **Grow replay:** "Ver crescer" replays history from real dates. Particles condense onto the brain shell and each bot's nebula grows with its item count.
- **ASCII hands intro:** two hands from the public domain Creation of Adam fresco, converted to ASCII by a script and stored as a small JSON asset. A spark between the fingertips explodes into particles that flow into the brain and hand over to the replay.
- **Interface:** an 8-bit pixel look, mostly black, with local open-licensed fonts and pixel icons. Bot colors appear only as accents.

Why: the aim was something worth leaving open, with the live work readable at a glance. Learned: a stalled frame in the intro came from a GPU-accelerated canvas read, and marking those canvases as read-heavy fixed it.

## 2026-12-28: v1 prototype, and why it was dropped

The first version followed the design: a point cloud with one core per bot and a timeline slider. It was built with 119 tests and ran at 135 fps with 3000 points. The owner tested it in Obsidian and rejected it: it did not look like a brain, the timeline bar was confusing, and it was not beautiful.

A diagnosis also found why it never showed what each bot was working on. Every live point was placed within a few units of its core, so the labels stacked and overlapped. And a finished worker with an open pull request was counted as live.

Learned: passing tests and good frame rates do not make a good visualization. The right next step was a throwaway visual prototype approved before any plugin code. The data layer from v1 survived, since the data was correct and only the view was wrong.

## 2026-12-27: the idea and the design

The goal: watch what each Orca bot is doing right now, and how its history grows over time, in a view that looks good. The inspiration was a "brain view" of agents, with the look and names made from scratch.

The key design choice was to have the plugin read Orca live. It runs the `orca` CLI and reads the bot folders directly, read-only, with no network and no keys. A second option wrote a snapshot file for the plugin to read, which could work on mobile but would lag and need scheduled automation. The third option was a separate local web page, which would not be a plugin. The first option won, so the plugin is desktop only and targets a Mac, where `orca` runs.

The design also set non-goals (no chat, no gamification, no editing) and anti-goals (never freeze Obsidian, never show secrets, never need a manual step), plus a yes/no definition of done.

Learned: writing the anti-goals first kept the later work honest. The read-only, no-network rule survived every redesign.
