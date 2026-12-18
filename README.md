# Cadence — Synced Lyric Stage (Brave / Chromium MV3)

Apple Music-inspired synced lyric overlay for **Spotify Web** (`open.spotify.com`) and **YouTube Music** (`music.youtube.com`) in Brave and Chromium-based browsers.

## Install in Brave / Chromium

1. Clone or download this repository.
2. Open `brave://extensions` (or `chrome://extensions`) and enable **Developer mode**.
3. Click **Load unpacked** and select the repository folder (containing `manifest.json`).
4. Open [Spotify Web](https://open.spotify.com/) or [YouTube Music](https://music.youtube.com/), play a track, and click **Cadence** in the player bar (or press `Alt+L`).

## Features

- **Dynamic 4-Color Mesh Backdrop**: Extracts dominant and vibrant colors from album artwork (`colorExtractor.js`) to drive four rotating gradient orbs (`--mesh-1`–`--mesh-4`) and a dynamic accent (`--accent`) across the stage, Island HUD, and PiP window.
- **Synced & Enhanced `.lrc` Lyrics**: Queries LRCLIB (`background.js`), caches results in `IndexedDB` for instant `0ms` offline loads (`lyricsEngine.js`), and supports line-level `[mm:ss.xx]` timestamps, word-level `<mm:ss.xx>` karaoke timings, `[offset:]` headers, multi-timestamp lines, and plain-text fallback.
- **Per-Track Sync & Custom `.lrc`**: Fine-tune lyric timing in `-50ms` / `+50ms` steps (`[` / `]` or the `⚙` popover), re-fetch lyrics on demand, or paste/import your own `.lrc` / `.txt` file per track.
- **9 Visual Stages (4 Classic Scroll + 5 Coverless Kinetic)**: Switch instantly via the top stage pill bar, number keys `1`–`9`, `←` / `→`, or the toolbar popup.
- **Kinetic Stage Shuffle (`Shuffle` Button)**:
  - Located in the top stage selector bar next to the 5 kinetic stages.
  - Cycles exclusively through **Prism**, **Ember**, **Monolith**, **Tide**, and **Rapid** in randomized order without back-to-back repeats.
  - Picks up directly from whichever kinetic stage you're currently on (or smoothly enters a random one if you're on a classic stage), starts shuffling after **10s**, and holds each design for a randomized **5–10s**.
  - Transitions smoothly with a `0.95s` elemental crossfade/blur blend and a `240ms` lyric canvas morph.
  - Clicking **Shuffle** again stops the cycle and leaves you on the current design (also pauses automatically when the stage is closed or in Island mode, and stops on manual stage selection).
- **Transport & Playback Controls**: Play/Pause, Next/Previous track, Shuffle, Repeat One, interactive progress scrubber, and click-any-lyric (or "Next" preview) to seek directly to that timestamp.
- **Dynamic Island Compact HUD (`D`)**: Collapses the full overlay into a compact floating pill showing album art, the active line, the upcoming line, and quick playback controls.
- **Always-on-Top Document Picture-in-Picture (`P`)**: Pops synced scrolling lyrics and album art into a standalone floating window that stays synced even when the music tab is in the background.
- **Toolbar Popup (`popup/`)**: Quick stage toggle, PiP launcher, stage selector, **Auto-open on song play**, and **Reduced Motion** mode.

---

## The 9 Visual Designs

### Classic Scroll Stages (with Album Art & Spring Scrolling)

All four classic stages feature a two-column layout with spring-physics `translateY` lyric scrolling, edge fade masks, click-to-seek lines, invisible scrollbar-free mouse wheel scrolling (which temporarily clears blur to read ahead and snaps back after `2.6s` or on line click), and depth-of-field blur on inactive lines that also clears on hover.

1. **Glass (`1` — `apple-glass`)**
   - **Living Canvas Backdrop**: Replaces the generic orbs with a full-bleed, heavily blurred and saturated version of the current album artwork (`1.45x` scale, `blur(68px) saturate(1.9) brightness(0.52)`) drifting and rotating organically (pauses on pause) beneath a lighter `rgba(12, 13, 18, 0.32)` frosted veil so the cover's real colors shine through.
   - **Elastic Wave & Vocalist Grouping**: Spring-physics `translateY` scrolling (`0.72s`) ripples upcoming lines up with staggered `--wave-delay` bounce; alternates left/right alignment across `v2:` tags and randomized line-count blocks (`3–8` lines chosen across the song) with tighter intra-verse spacing, clear section breaks, softer indented `(backing vocals)`, and invisible wheel-scroll read-ahead.
2. **Vinyl (`2` — `neon-vinyl`)**
   - Replaces the square album cover with a spinning vinyl record featuring concentric disc grooves, a rotating album-art center label, and a spindle (spin pauses automatically when playback pauses).
   - Framed with an accent-colored neon rim glow, while active lyric lines gain a left accent bar and horizontal gradient highlight.
3. **Editorial (`3` — `editorial`)**
   - High-contrast magazine layout over a deeper charcoal veil (`rgba(11, 12, 16, 0.84)`).
   - Sharp-cornered album cover with an offset accent drop-shadow block, italic Georgia serif track titles, serif lyric typography separated by subtle hairline dividers, and accent-colored active lines without text glow.
4. **Zen (`4` — `minimal-zen`)**
   - Distraction-free centered cinema lyrics over a deep dark veil (`rgba(8, 9, 13, 0.8)`).
   - Shrinks the album art and track title/artist into a compact, semi-transparent corner badge at the bottom-left so centered lyrics take full focus.

### Coverless Full-Screen Kinetic Stages

Full-screen lyric stages that hide the album column to showcase large, animated typography, elemental background layers, and subtle bottom track watermarks. Stages 7–9 are also driven by `LyricEnergyEngine` (`--energy`, `--ambient-pulse`, and `--line-progress`), reacting smoothly to phrase cadence and pacing without capturing raw audio.

5. **Prism (`5` — `kinetic-prism`)**
   - **Atmosphere**: Two diagonal blurred light beams sweeping across the screen in opposite directions around a slowly rotating central diamond outline.
   - **Typography & Motion**: Phrases cycle through 4 alternating screen anchor zones (top-left, center-right, bottom-left, center). Words rise cleanly out of vertical clip masks with subtle tilt and blur-to-sharp stagger, then lift and dissolve upward on exit.
    <img width="1920" height="1080" alt="image" src="https://github.com/user-attachments/assets/8ffe98d4-cf17-43ac-ba6f-c0082543b717" />

6. **Ember (`6` — `ember-drift`)**
   - **Atmosphere**: Full-bleed fixed living backdrop (`position: fixed; inset: 0`) topped with a dark radial vignette so there are no top or bottom bars—featuring the track's blurred album artwork (`1.3x` scale) with a slow Ken Burns pan/zoom (pauses on pause), or a mirrored muted looping Canvas `<video>` on Spotify Web when present.
   - **Typography & Motion**: Z-axis rack-focus + Swiss poster typography. Highlights each line's longest non-filler hero word (`>= 4` letters, falling back to the last word) in sleek light-weight type (`#f8f8f8`), framed above and below by small, thin, wide-tracked uppercase words. Phrases pull forward into sharp focus from behind (`0.62s`), gently push toward the lens (`scale(1)` to `1.045` over `6s`), and blur past the camera on exit (`0.42s`), falling back to a static centered fade under Reduced Motion.
    <img width="1917" height="971" alt="Screenshot 2026-12-18 194511" src="https://github.com/user-attachments/assets/985c4fc7-8984-4ab7-87cd-2f588e9501a3" />
7. **Monolith (`7` — `monolith-echo`)**
   - **Atmosphere**: Architectural centered hairline crosshairs, a vertical sweeping scanline, and dual concentric radar rings that pulse and scale with `--energy` and `--ambient-pulse`.
   - **Typography & Motion**: Features a massive outlined background echo of the phrase's longest word, a solid unified slab clip-wipe entrance, an energy-reactive accent underline rule, and an interactive on-deck **"Next"** line preview directly beneath the active phrase.
    <img width="1920" height="1080" alt="image" src="https://github.com/user-attachments/assets/ac4e1900-a0c2-4c91-9cbc-245b0812efe1" />
8. **Tide (`8` — `liquid-tide`)**
   - **Atmosphere**: Full-bleed blurred album-cover color blobs beneath a breathing central aura, dual concentric ripple rings, and two layered SVG sine-wave horizons along the bottom driven by the track's extracted palette (`--accent-rgb` and `--mesh-2-rgb`) that drift and swell with `--energy`.
   - **Typography & Motion**: Centered phrases step smoothly through top, middle, and bottom tide elevations. Words crest in like buoyant swells and continue a gentle staggered ocean bob while active, paired with a progressive **"Next"** line preview below.
    <img width="1920" height="1080" alt="image" src="https://github.com/user-attachments/assets/46dd06c8-49b6-4129-a40d-2291ab5cccfd" />
9. **Rapid (`9` — `rapid-shutter`)**
   - **Atmosphere**: Full-bleed blurred album-cover color blobs softened by a dark frosted veil (`rgba(10, 11, 16, 0.42)`) and a crisp hairline perimeter frame built for dense, fast rap tracks.
   - **Typography & Motion**: Left-aligned, high-contrast typography with dense-line auto-sizing, an energy-compressed vertical accent edge bar, a horizontal `--line-progress` bar paced to the active vocal window (completing when vocals end rather than stretching across instrumental gaps), clean shutter-out dismissal during long instrumental-only sections, timestamp-compressed horizontal clip-path shutter wipes, and live word-by-word contrast punch locked to song time (`<mm:ss.xx>` word timings when present, or proportional phrasing fallback).
    <img width="1920" height="1080" alt="image" src="https://github.com/user-attachments/assets/7889657e-f99c-4ff0-98b3-544c72eabdce" />
 
---

## Architecture

- `manifest.json` — Manifest V3 configuration for Spotify Web & YouTube Music
- `content.js` — Shadow DOM UI, Spotify/YTM `PlayerBridge`, `LyricEnergyEngine`, spring-physics scroll, kinetic stage renderer & shuffle controller, Dynamic Island HUD, and Document Picture-in-Picture
- `styles.css` — 4-orb dynamic mesh, depth-of-field blur, all 9 stage layouts, elemental animations, and smooth kinetic stage crossfades
- `lyricsEngine.js` — `.lrc` & word-timing parser, LRCLIB lookup, and `IndexedDB` 0ms offline cache
- `colorExtractor.js` — `<canvas>` 4-color dominant/vibrant palette extractor
- `background.js` — CSP-free LRCLIB & high-res album art fetcher + settings/per-track preference storage
- `popup/` — Toolbar popup controls

## Shortcuts

- `Alt + L` — Toggle Cadence Stage
- `1` – `9` / `←` `→` — Switch Visual Stage (stops Kinetic Shuffle if active)
- `D` — Toggle Dynamic Island Compact HUD
- `P` — Toggle always-on-top Document Picture-in-Picture window
- `[` / `]` — Nudge lyric sync `-50ms` / `+50ms`
- `Space` — Play / Pause
- `Esc` — Close modal or Stage
