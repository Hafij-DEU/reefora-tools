// SPDX-License-Identifier: GPL-3.0-only
import { SITES } from "./sites.js";
import { qr } from "./qr.js";

const $ = id => document.getElementById(id);
const local = chrome.storage.local;
const note = $("note");
let timer = 0;

function say(text, good = true) {
  clearTimeout(timer);
  note.textContent = text;
  note.classList.toggle("bad", !good);
  if (text && good) timer = setTimeout(say, 6000, "");
}
const tabNow = async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0];

const { id: windowId } = await chrome.windows.getCurrent();

// Tools that are in this small window itself

function open(id) {
  for (const part of ["qr", "text"]) $(part).hidden = part !== id || !$(part).hidden;
  return !$(id).hidden;
}
function drawCode(url) {
  const code = qr(url);
  if (!code) return false;
  const canvas = $("qr").querySelector("canvas");
  const [dot, edge] = [8, 4];
  canvas.width = canvas.height = (code.length + 2 * edge) * dot;
  const paper = canvas.getContext("2d");
  paper.fillStyle = "#fff";
  paper.fillRect(0, 0, canvas.width, canvas.height);
  paper.fillStyle = "#000";
  code.forEach((row, y) => row.forEach((on, x) => on && paper.fillRect((x + edge) * dot, (y + edge) * dot, dot, dot)));
  $("qr").querySelector("p").textContent = url;
  return true;
}
const here = {
  async ai() {
    // At once: the browser only allows it right after a click.
    if (chrome.sidePanel) await chrome.sidePanel.open({ windowId });
    else {
      const { aiSite } = await local.get({ aiSite: "chatgpt" });
      await chrome.tabs.create({ url: (SITES.find(s => s[0] === aiSite) ?? SITES[0])[2] });
    }
    close();
  },
  async qr() {
    if (!open("qr")) return;
    const { url } = await tabNow();
    if (!/^https?:/.test(url ?? "") || !drawCode(url)) {
      $("qr").hidden = true;
      say(/^https?:/.test(url ?? "") ? "The address of this page is too long." : "Use this on a website.", false);
    }
  },
  text() {
    if (open("text")) $("text").querySelector("textarea").focus();
  },
  file: () => chrome.tabs.create({ url: "file.html" }),
  options: () => chrome.runtime.openOptionsPage(),
  new: () => chrome.tabs.create({ url: "whatsnew.html" }),
};

document.addEventListener("click", async e => {
  const block = e.target.closest("[data-tool]");
  if (!block || block.ariaBusy === "true") return;
  const { tool } = block.dataset;
  say("");
  if (here[tool]) return here[tool]();
  block.ariaBusy = "true";
  const { id } = await tabNow();
  const done = await chrome.runtime.sendMessage({ use: tool, tabId: id }).catch(() => null);
  block.ariaBusy = "false";
  // What these do is seen on the page.
  if (done?.ok && ["read", "view", "translate", "pdf"].includes(tool)) return close();
  say(done?.text ?? "That did not work. Try again.", !!done?.ok);
});

// Translate a text

const form = $("text");
const [area, language, out] = ["textarea", "select", "output"].map(n => form.querySelector(n));
async function translateText() {
  out.textContent = "…";
  const reply = await chrome.runtime.sendMessage({ translate: [area.value], to: language.value }).catch(() => null);
  out.textContent = reply?.ok ? reply.texts[0] : "The translation service did not answer. Try again later.";
}
form.onsubmit = e => {
  e.preventDefault();
  translateText();
};
async function takeWords() {
  const { words } = await chrome.storage.session.get("words");
  if (!words) return;
  await chrome.storage.session.remove("words");
  form.hidden = false;
  $("qr").hidden = true;
  area.value = words.slice(0, 4500);
  translateText();
}

// Websites in English

async function paint() {
  $("english").ariaChecked = String((await local.get({ englishOn: true })).englishOn);
}
$("english").onclick = async () => {
  await local.set({ englishOn: $("english").ariaChecked !== "true" });
};

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local") paint();
  else if (changes.words?.newValue) takeWords();
});
chrome.runtime.onMessage.addListener(message => void (typeof message?.note === "string" && say(message.note)));
language.value = (await local.get({ to: "en" })).to;
paint();
takeWords();
