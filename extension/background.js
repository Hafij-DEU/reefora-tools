// SPDX-License-Identifier: GPL-3.0-only
// Does what the panel, the keys and the right-click menu ask for.

const local = chrome.storage.local;
const session = chrome.storage.session;

// The panel. Browsers without a side panel, such as Opera, show it as a pop-up.
if (chrome.sidePanel) chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
else chrome.action.setPopup({ popup: "panel.html" });

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: "read", title: "Read aloud from here", contexts: ["selection"] });
    chrome.contextMenus.create({ id: "words", title: "Translate these words", contexts: ["selection"] });
    chrome.contextMenus.create({ id: "translate", title: "Translate this page", contexts: ["page"] });
  });
  const { version } = chrome.runtime.getManifest();
  const { seen } = await local.get("seen");
  if (seen === version || !["install", "update"].includes(reason)) return;
  await local.set({ seen: version, updatedAt: Date.now() });
  chrome.tabs.create({ url: "whatsnew.html" });
});

// Translation

async function translate(texts, to = "en") {
  if (!texts.length || texts.length > 100 || !texts.every(t => typeof t === "string")) return { ok: false };
  const url = `https://translate.googleapis.com/translate_a/t?client=gtx&sl=auto&tl=${encodeURIComponent(to)}&format=text`;
  const reply = await fetch(url, { method: "POST", body: new URLSearchParams(texts.map(t => ["q", t])), credentials: "omit", referrerPolicy: "no-referrer" });
  if (!reply.ok) throw new Error(`The translation service answered ${reply.status}`);
  const out = (await reply.json()).map(t => (Array.isArray(t) ? t[0] : t));
  return { ok: out.length === texts.length, texts: out };
}

// Pictures of a page

const wait = ms => new Promise(done => setTimeout(done, ms));
const inPage = async (tab, func, ...args) => (await chrome.scripting.executeScript({ target: { tabId: tab.id }, func, args }))[0]?.result;
const say = text => chrome.runtime.sendMessage({ note: text }).catch(() => {});

function fileName(tab, end) {
  const title = (tab.title || "Page").replace(/[\\/:*?"<>|~\p{C}]+/gu, " ").replace(/\s+/g, " ").trim().replace(/^\.+/, "").slice(0, 80).trim();
  return `${title || "Page"}.${end}`;
}
const save = (tab, url) => chrome.downloads.download({ url, filename: fileName(tab, "png") });

async function snapshot(tab) {
  await save(tab, await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" }));
  return "Snapshot saved in your downloads.";
}

/** Longer pictures cannot be made. */
const MOST_PIXELS = 30000;
/** Browsers allow two pictures a second. */
const BETWEEN_MS = 550;

async function scrollShot(tab) {
  const page = await inPage(tab, () => {
    const at = { x: scrollX, y: scrollY };
    const style = document.createElement("style");
    style.id = "reefora-shot";
    style.textContent = "html { scroll-behavior: auto !important; } ::-webkit-scrollbar { display: none !important; }";
    document.documentElement.append(style);
    return { at, height: Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0), view: innerHeight, scale: devicePixelRatio };
  });
  let canvas = null;
  let paper = null;
  let cut = false;
  try {
    const height = Math.min(page.height, Math.floor(MOST_PIXELS / page.scale));
    cut = height < page.height;
    for (let y = 0; y < height; y += page.view) {
      const top = await inPage(tab, (y, first) => {
        // Bars that stay in place would be in every part of the picture.
        if (!first) {
          for (const e of document.querySelectorAll("body *")) {
            if (e.dataset.reeforaShot === undefined && /fixed|sticky/.test(getComputedStyle(e).position)) {
              e.dataset.reeforaShot = e.style.visibility;
              e.style.setProperty("visibility", "hidden", "important");
            }
          }
        }
        scrollTo({ left: 0, top: y, behavior: "instant" });
        return scrollY;
      }, y, y === 0);
      say(`Scroll shot: ${Math.round((100 * y) / height)}%`);
      await wait(BETWEEN_MS);
      if (!(await chrome.tabs.get(tab.id)).active) throw new Error("Stay on the page until the picture is ready.");
      const shot = await createImageBitmap(await (await fetch(await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" }))).blob());
      const scale = shot.height / page.view;
      canvas ??= new OffscreenCanvas(shot.width, Math.round(height * scale));
      paper ??= canvas.getContext("2d");
      paper.drawImage(shot, 0, Math.round(top * scale));
      shot.close();
    }
  } finally {
    await inPage(tab, at => {
      document.getElementById("reefora-shot")?.remove();
      for (const e of document.querySelectorAll("[data-reefora-shot]")) {
        e.style.visibility = e.dataset.reeforaShot;
        delete e.dataset.reeforaShot;
      }
      scrollTo({ left: at.x, top: at.y, behavior: "instant" });
    }, page.at).catch(() => {});
  }
  const picture = await canvas.convertToBlob({ type: "image/png" });
  const url = await new Promise((done, failed) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result);
    reader.onerror = () => failed(reader.error);
    reader.readAsDataURL(picture);
  });
  await save(tab, url);
  return cut ? "Saved in your downloads. The page is very long, so its end is missing." : "Scroll shot saved in your downloads.";
}

// The tools

const READER = chrome.runtime.getURL("reader.html");
const OWN = chrome.runtime.getURL("");

const tools = {
  async read(tab) {
    if (tab.url?.startsWith(READER)) await chrome.runtime.sendMessage({ readHere: tab.id });
    else await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["page/main-text.js", "page/speak.js"] });
  },
  async view(tab) {
    if (tab.url?.startsWith(READER)) {
      // Not with "back": the browser skips pages that were not clicked in.
      const key = "view:" + new URL(tab.url).hash.slice(1);
      const { [key]: page } = await session.get(key);
      return void (await (page ? chrome.tabs.update(tab.id, { url: page.url }) : chrome.tabs.goBack(tab.id)));
    }
    const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["page/main-text.js", "page/extract.js"] });
    if (!result) throw new Error("There is no article on this page.");
    const id = crypto.randomUUID();
    // Only the last few: they are kept in memory.
    const { views = [] } = await session.get("views");
    const old = views.splice(0, Math.max(0, views.length - 4));
    await session.remove(old.map(v => "view:" + v));
    await session.set({ ["view:" + id]: { ...result, url: tab.url }, views: [...views, id] });
    await chrome.tabs.update(tab.id, { url: `${READER}#${id}` });
  },
  async translate(tab) {
    if (tab.url?.startsWith(READER)) throw new Error("Leave the reading view first, then translate.");
    await chrome.tabs.sendMessage(tab.id, { translatePage: true }, { frameId: 0 });
  },
  shot: snapshot,
  whole: scrollShot,
  async pdf(tab) {
    if (tab.url?.startsWith(READER)) await chrome.runtime.sendMessage({ printHere: tab.id });
    else await inPage(tab, () => void setTimeout(print));
    return "Choose “Save as PDF” in the window that opens.";
  },
};

async function use(name, tab) {
  if (!Object.hasOwn(tools, name) || !tab) return { ok: false, text: "There is no page to use." };
  const usable = /^(https?|file):/.test(tab.url ?? "") || tab.url?.startsWith(READER);
  if (!usable && name !== "shot") return { ok: false, text: tab.url?.startsWith(OWN) ? "Use this on a website." : "The browser does not allow this on its own pages. Use it on a website." };
  try {
    return { ok: true, text: (await tools[name](tab)) ?? "" };
  } catch (e) {
    const text = String(e?.message ?? e);
    if (/cannot access|cannot be scripted|receiving end|gallery/i.test(text)) return { ok: false, text: "This page cannot be used. Load it again, or try another website." };
    return { ok: false, text };
  }
}

chrome.commands.onCommand.addListener((name, tab) => void use(name, tab));
chrome.contextMenus.onClicked.addListener(async ({ menuItemId, selectionText }, tab) => {
  if (menuItemId !== "words") return void use(menuItemId, tab);
  // The panel may only be opened at once, before anything is waited for.
  const opened = chrome.sidePanel?.open({ windowId: tab.windowId });
  await session.set({ words: selectionText });
  await opened;
});

// Messages

let making = null;
/** The page without a window that plays the voice. */
async function player() {
  if (await chrome.offscreen.hasDocument()) return;
  making ??= chrome.offscreen.createDocument({ url: "player.html", reasons: ["AUDIO_PLAYBACK", "BLOBS"], justification: "Plays the voice of read aloud." }).finally(() => (making = null));
  await making;
}

/** The text of a page, for the AI. */
async function textOf({ textOf: tabId }) {
  const { url = "", title } = await chrome.tabs.get(tabId);
  if (url.startsWith(READER)) {
    const { ["view:" + new URL(url).hash.slice(1)]: page } = await session.get("view:" + new URL(url).hash.slice(1));
    if (!page) return { ok: false };
    const words = part => (typeof part === "string" ? part : part[2].map(words).join("") + (/^(p|h\d|li|pre|blockquote|tr|figcaption)$/.test(part[0]) ? "\n" : " "));
    return { ok: true, title: page.title, url: page.url, text: page.parts.map(words).join("") };
  }
  const target = { tabId };
  await chrome.scripting.executeScript({ target, files: ["page/main-text.js"] });
  const [{ result }] = await chrome.scripting.executeScript({ target, func: () => (reeforaMainText() ?? document.body)?.innerText ?? "" });
  return { ok: !!result.trim(), title, url, text: result };
}

const answers = {
  textOf,
  use: async ({ use: name, tabId }) => use(name, await chrome.tabs.get(tabId)),
  translate: ({ translate: texts, to }) => translate(texts, to),
  player: async () => (await player(), true),
  async leaving({ leaving }, { tab }) {
    await session.set({ ["from:" + tab.id]: { url: leaving, at: Date.now() } });
  },
  async cameFrom(_, { tab }) {
    const key = "from:" + tab?.id;
    const { [key]: from } = await session.get(key);
    await session.remove(key);
    return from && Date.now() - from.at < 20000 ? from.url : null;
  },
};
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  const name = Object.keys(answers).find(n => message?.[n] !== undefined);
  if (!name) return;
  answers[name](message, sender).then(r => reply(r ?? null), e => reply({ ok: false, text: String(e?.message ?? e) }));
  return true;
});
chrome.tabs.onRemoved.addListener(id => void session.remove("from:" + id));
