# Reefora Tools

Small everyday tools for Brave, Chrome, Edge and other Chromium browsers, together in one side panel.

![Reading view with read aloud, and the side panel](docs/screenshot.png)

- **Ask AI**: ChatGPT, Gemini, Claude, Copilot, Perplexity, DeepSeek, Grok or Le Chat next to your page, with your own login. "Add page" puts the text of the page into the box; you send it yourself. With "Live" this happens when you click into the AI. Live is off until you turn it on.
- **Reading view**: only the text and pictures of an article.
- **Read aloud**: reads the page and marks each sentence.
- **Translate**: the whole page, or words that you type or paste.
- **Snapshot and scroll shot**: a picture of what you see, or of the whole page.
- **Save PDF, QR code, open file.**
- **Websites in English**: opens a website's own English version. If there is none, it offers to translate.

## Install

1. Download `reefora-tools-extension-….zip` from the [latest release](https://github.com/Hafij-DEU/reefora-tools/releases/latest) and unpack it into a folder that you keep.
2. Open `brave://extensions` (or `chrome://extensions`, `edge://extensions`) and turn on **Developer mode**.
3. Click **Load unpacked** and choose the folder.
4. Click the Reefora button in the toolbar, or press Alt+Q.

On Ubuntu, [Reefora Hub](https://github.com/Hafij-DEU/Application-hub) downloads and updates the folder for you. After an update, click the round arrow on the extension's card.

## What leaves your computer

Nothing goes to the makers of Reefora Tools. Text that you translate is sent to Google Translate. A page that you add to an AI, by "Add page" or Live, is sent to that AI website. For pages without an English version, the extension asks before it translates, unless you turn that question off.

It needs access to all websites because the tools work on the page that you have open. AI websites do not allow themselves to be shown inside another page; the extension lifts that for its side panel only, not for your tabs.

## Natural voices (optional, Linux)

Read aloud uses the voices of the browser. For the voices Amy and Ryan there is a small helper in Rust, in `voice/`. It only listens on this computer (`127.0.0.1:47831`), only answers this extension, starts when it is needed and stops after 90 seconds.

It is not in the releases, because it needs [Piper](https://github.com/rhasspy/piper) and [voices](https://github.com/rhasspy/piper-voices) that have their own licences (Ryan: CC BY-NC-SA 4.0). To build a package from a folder with Piper, and the two voices in `voices/`: `packaging/build.sh SPEECH_DIR WORK_DIR`.

## Development

- `extension/` is the extension, without any build step.
- `node tests/check.mjs WORK_DIR BROWSER` tries everything in a real browser with an empty profile. The voice helper must be running.
- `AI=chatgpt,gemini node tests/check.mjs …` tries Ask AI with the real websites. Claude, Le Chat and DeepSeek stop automatic browsers, so those need a try by hand.
- A new version needs its number in `extension/manifest.json` and its entry in `extension/changelog.json`, which What's new shows.

GPL-3.0. Not affiliated with the AI websites, Google or the makers of the browsers.
