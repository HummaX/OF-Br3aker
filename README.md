<p align="center">
  <img src="icon.svg" width="80" alt="OF-Br3aker" />
</p>

<h1 align="center">OF-Br3aker</h1>

## How to Run

1. **Clone the repo**
   ```bash
   git clone https://github.com/HummaX/OF-Br3aker.git
   cd OF-Br3aker
   ```

2. **Load in Firefox**
   - **Manual:** Open `about:debugging#/runtime/this-firefox` -> **Load Temporary Add-on...** -> select `manifest.json`.
   - **Or via `web-ext`:**
     ```bash
     npx --yes web-ext run --source-dir . --start-url https://onlyfans.com
     ```

3. **Enable & Pin**
   - In `about:addons` -> **OF-Br3aker** -> **Permissions**, turn ON **Access your data for all websites**.
   - Click the **Extensions** button in the Firefox toolbar -> **Pin to Toolbar**.

4. **Use**
   - Click **Play** on any video to open background tabs and auto-play that video.
   - Click the **OF-Br3aker** toolbar icon to toggle ON/OFF, adjust tab count (`2–100`), stagger delay, mute spawned tabs, or click **Terminate All Tabs**.
   - **Shortcuts:** `Alt+Shift+X` closes all spawned tabs · `Alt+Shift+T` toggles ON/OFF.
