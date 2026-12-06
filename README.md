<p align="center">
  <img src="icon.svg" width="92" alt="OF-Br3aker logo" />
</p>

<h1 align="center">OF-Br3aker</h1>

<p align="center">
  <strong>Firefox Manifest V3 extension that spawns 19 background tabs for a clicked video, auto-plays that exact video in every spawned tab, and closes all spawned tabs in one click.</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Firefox-Manifest%20V3-FF7139?logo=firefoxbrowser&logoColor=white" alt="Firefox Manifest V3" />
  <img src="https://img.shields.io/badge/API-Tabs%20%26%20Action-38BDF8" alt="Tabs and Action API" />
  <img src="https://img.shields.io/badge/Kill%20Switch-One--Click%20Terminate-DC2626" alt="One-Click Terminate" />
</p>

---

## Features

- **Multi-Tab Video Spawning (`TOTAL_TABS = 20`)**: Clicking `button.vjs-big-play-button` inside a `.video-wrapper` automatically opens **19 background tabs** (`active: false`) of the same page.
- **Exact Video Fingerprinting**: Strips query parameters/tokens from the wrapper's `<img>` `src`, `<video>` `poster`, or `.vjs-poster` CSS `background-image` pathname, with a `.video-wrapper` DOM index fallback.
- **Reliable Auto-Scroll & Auto-Play**: Spawned tabs query the background script (`GET_TARGET_VIDEO`), wait up to **15 seconds** via `MutationObserver` for the target `.video-wrapper`, scroll it into view (`block: "center"`), click its play button, and verify playback after **1.5 seconds** (automatically falling back to `video.muted = true` if Firefox blocks unmuted autoplay).
- **Infinite-Loop Protection**: Spawned tabs never re-trigger new spawns, and a **15-second cooldown** per page + video fingerprint prevents accidental duplicate bursts.
- **One-Click Terminate & Live Badge**: The **OF-Br3aker** toolbar icon shows a red badge with the number of active spawned tabs. Clicking the icon immediately closes all spawned tabs and resets the badge.

---

## Installation

### Method 1: Load Manually in Firefox (Temporary Add-on)

1. Clone or download this repository:
   ```bash
   git clone https://github.com/HummaX/OF-Br3aker.git
   cd OF-Br3aker
   ```
2. Open Firefox and navigate to:
   ```text
   about:debugging#/runtime/this-firefox
   ```
3. Click **Load Temporary Add-on...** and select `manifest.json` inside the `OF-Br3aker` folder.
4. Open `about:addons` -> **OF-Br3aker** -> **Permissions** and confirm **Access your data for all websites** is turned **ON**.

### Method 2: Launch via `web-ext` (Recommended for Testing)

Requires [Node.js](https://nodejs.org/):

```bash
git clone https://github.com/HummaX/OF-Br3aker.git
cd OF-Br3aker
npx --yes web-ext run --source-dir . --start-url https://onlyfans.com
```

To launch using a safe temporary clone of your existing Firefox profile (so your login session stays available without modifying your main profile), pass `--firefox-profile`:

```powershell
npx --yes web-ext run --source-dir . --firefox-profile "$env:APPDATA\Mozilla\Firefox\Profiles\<your-profile>" --start-url https://onlyfans.com
```

---

## How to Use

1. **Pin the toolbar icon**: Click the **Extensions** (puzzle-piece) button in Firefox, click the gear icon next to **OF-Br3aker**, and choose **Pin to Toolbar**.
2. **Grant site access if prompted**: If Firefox MV3 shows a notification dot on the Extensions button, click it and allow **OF-Br3aker** on the current site.
3. **Play a video**: Open any feed or post and click the play button (`button.vjs-big-play-button`) on the video you want.
   - **19 background tabs** open and automatically scroll to and play only that video.
   - The **OF-Br3aker** toolbar icon displays a red badge (`19`).
4. **Terminate all spawned tabs**: Click the **OF-Br3aker** toolbar icon anytime to close every spawned tab in one click.

---

## Configuration

Constants can be adjusted at the top of `background.js` and `content.js`:

| File | Constant | Default | Purpose |
| :--- | :--- | :--- | :--- |
| `background.js` | `TOTAL_TABS` | `20` | Total tabs including the original tab (`19` spawned) |
| `background.js` | `COOLDOWN_MS` | `15000` | Per-video cooldown window in milliseconds |
| `content.js` | `WAIT_TIMEOUT_MS` | `15000` | Max `MutationObserver` wait time in spawned tabs |
| `content.js` | `PLAY_VERIFY_DELAY_MS` | `1500` | Delay before checking `video.paused` and muting fallback |

---

## Project Structure

```text
OF-Br3aker/
├── manifest.json   # Firefox MV3 manifest (tabs, <all_urls>, action, scripts)
├── background.js   # Tab spawning, cooldowns, tracking, and one-click terminate
├── content.js      # Click capture, fingerprinting, MutationObserver, auto-play
├── icon.svg        # Extension & toolbar action icon
├── .gitignore      # Excludes web-ext-artifacts/ and OS/editor clutter
└── README.md       # Documentation and Git workflow guide
```

---

## Debugging Logs

- **Page / Content Script (`content.js`)**: Press `F12` on the active tab -> **Console** -> filter for `[OF-Br3aker]`.
- **Background Script (`background.js`)**: Open `about:debugging#/runtime/this-firefox` -> click **Inspect** next to **OF-Br3aker**.

---

## Git & GitHub Guide

### Clone & Verify Locally

```bash
git clone https://github.com/HummaX/OF-Br3aker.git
cd OF-Br3aker
npx --yes web-ext lint --source-dir .
```

### Make Changes & Push Updates

```bash
# 1. Check modified files
git status

# 2. Validate extension manifest & scripts
npx --yes web-ext lint --source-dir .

# 3. Stage, commit, and push to main
git add .
git commit -m "Describe your change"
git push origin main
```

### Build a Distributable `.zip` Package

```bash
npx --yes web-ext build --source-dir . --overwrite-dest
# Output is written to ./web-ext-artifacts/ (ignored by .gitignore)
```
