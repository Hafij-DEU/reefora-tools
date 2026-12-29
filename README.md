# Reefora Tools

Small everyday tools for Brave, Chrome, Edge and other Chromium browsers, together in one small window. Ask AI opens in the side panel and stays there while you use the other tools.

![Reading view with read aloud, and the small window of the tools](docs/screenshot.png)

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

## The voice Amy

Read aloud can speak with Amy, a natural English voice. She runs inside the extension, on your computer. She is not in the download: press "Get Amy" the first time. She is then fetched once (63 MB) from [her makers](https://huggingface.co/rhasspy/piper-voices), checked and kept for offline use. She takes about 300 MB of memory while she reads, and gives it back half a minute after you stop. For other languages the voices of the browser are used.

The engines are in `extension/voice/`, with their licences in `LICENSES.txt`.

## Development

- `extension/` is the extension, without any build step. `packaging/build.sh` makes the zip.
- `node tests/check.mjs WORK_DIR BROWSER` tries everything in a real browser with an empty profile. It fetches Amy; with `AMY=file.onnx` it uses a file that you have.
- `AI=chatgpt,gemini node tests/check.mjs …` tries Ask AI with the real websites. Claude, Le Chat and DeepSeek stop automatic browsers, so those need a try by hand.
- A new version needs its number in `extension/manifest.json` and its entry in `extension/changelog.json`, which What's new shows.

GPL-3.0. Not affiliated with the AI websites, Google or the makers of the browsers.
