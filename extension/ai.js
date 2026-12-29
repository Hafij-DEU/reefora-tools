// SPDX-License-Identifier: GPL-3.0-only
// An AI website in the panel. A page only goes there when the user presses "Add
// page", or goes to the AI while Live is on.
import { SITES } from "./sites.js";

const $ = id => document.getElementById(id);
const local = chrome.storage.local;
const box = $("ai");
const DEFAULTS = { aiSite: "chatgpt", aiLive: false, aiNot: [] };
/** Longer texts are cut. */
const MOST = 40000;
/** Copilot moves between its two addresses. */
const HOSTS = [...SITES.map(s => new URL(s[2]).hostname), "copilot.com", "www.copilot.com"];
const END = "[End of the page]";

let frame = null;
let given = "";
let set = DEFAULTS;

$("ai-site").append(...SITES.map(([key, name]) => new Option(name, key)));
const site = () => SITES.find(s => s[0] === set.aiSite) ?? SITES[0];
const tabNow = async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
const hostOf = tab => (/^https?:/.test(tab?.url ?? "") ? new URL(tab.url).hostname : "");

let timer = 0;
function say(text) {
  clearTimeout(timer);
  $("ai-note").textContent = text;
  if (text) timer = setTimeout(say, 7000, "");
}

/** AI websites refuse to be shown in another page. This only changes that for frames outside of tabs, so for the panel. */
function allow() {
  return chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [1],
    addRules: [{
      id: 1,
      action: { type: "modifyHeaders", responseHeaders: ["x-frame-options", "content-security-policy"].map(header => ({ header, operation: "remove" })) },
      condition: { requestDomains: HOSTS, resourceTypes: ["sub_frame"], tabIds: [chrome.tabs.TAB_ID_NONE] },
    }],
  });
}

async function load() {
  await allow();
  given = "";
  say("");
  frame?.remove();
  frame = Object.assign(document.createElement("iframe"), { title: site()[1], allow: "clipboard-write", src: site()[2] });
  box.append(frame);
}

async function paint() {
  set = await local.get(DEFAULTS);
  $("ai-site").value = site()[0];
  $("ai-live").ariaPressed = String(set.aiLive);
  $("ai-live").textContent = set.aiLive ? "● Live" : "○ Live";
  const host = hostOf(await tabNow());
  const not = set.aiNot.includes(host);
  $("ai-not").hidden = !set.aiLive || !host;
  $("ai-not").textContent = not ? `Live is off on ${host}. Turn on` : `Turn Live off on ${host}`;
}

/** Puts the page into the box of the AI, in the place of the one from before. */
async function give(asked) {
  const tab = await tabNow();
  if (!frame || !tab) return;
  if (!asked && (tab.incognito || set.aiNot.includes(hostOf(tab)))) return;
  const page = await chrome.runtime.sendMessage({ textOf: tab.id }).catch(() => null);
  if (!page?.ok) return void (asked && say("This page cannot be added."));
  // Another page may be open by now.
  if ((await tabNow())?.id !== tab.id) return;
  const cut = page.text.slice(0, MOST);
  const text = `[Page that is open now]\n${page.title}\n${page.url}\n\n${cut}${cut.length < page.text.length ? "\n[The text goes on.]" : ""}\n${END}\n\n`;
  if (!asked && text === given) return;
  const done = new Promise(answer => {
    const hear = e => {
      if (e.source !== frame?.contentWindow || typeof e.data?.reeforaDone !== "boolean") return;
      removeEventListener("message", hear);
      answer(e.data.reeforaDone);
    };
    addEventListener("message", hear);
    setTimeout(() => (removeEventListener("message", hear), answer(false)), 4000);
  });
  // Only the one of these websites that is there gets it.
  const names = site()[0] === "copilot" ? [new URL(site()[2]).origin, "https://copilot.com", "https://www.copilot.com"] : [new URL(site()[2]).origin];
  for (const name of names) frame.contentWindow.postMessage({ reeforaPage: text, end: END }, name);
  if (await done) {
    given = text;
    say(cut.length < page.text.length ? "The page is added. It is very long, so its end is missing." : "The page is added. Write your question below it.");
  } else if (asked) say("The AI has no box for the question yet. Sign in first, or wait a moment.");
}

export async function openAi() {
  await paint();
  document.body.classList.add("with-ai");
  box.hidden = false;
  if (!frame) await load();
}
/** Shows a message of another tool while the AI is open. */
export const noteAi = say;

/** Back to the tools. The conversation stays as it is. */
function closeAi() {
  box.hidden = true;
  document.body.classList.remove("with-ai");
}

// The user has clicked or typed in the AI. This comes from page/ai-box.js, the
// website cannot say it. Panels of other windows hear it too.
chrome.runtime.onMessage.addListener((message, sender) => {
  if (!message?.wentToAi || sender.id !== chrome.runtime.id || sender.tab) return;
  setTimeout(() => {
    if (frame && set.aiLive && document.hasFocus() && document.activeElement === frame) give(false);
  }, 60);
});

$("ai-back").onclick = closeAi;
$("ai-page").onclick = () => give(true);
$("ai-tab").onclick = () => chrome.tabs.create({ url: site()[2] });
$("ai-again").onclick = load;
$("ai-site").onchange = async () => {
  await local.set({ aiSite: $("ai-site").value });
  await paint();
  load();
};
$("ai-live").onclick = async () => {
  const on = !set.aiLive;
  await local.set({ aiLive: on });
  say(on ? "Live is on: when you click into the AI, the text of the page you have open is put into its box, and the AI company can see it." : "Live is off.");
};
$("ai-not").onclick = async () => {
  const host = hostOf(await tabNow());
  const { aiNot } = await local.get(DEFAULTS);
  await local.set({ aiNot: aiNot.includes(host) ? aiNot.filter(h => h !== host) : [...aiNot, host] });
};
chrome.storage.onChanged.addListener(paint);
chrome.tabs.onActivated.addListener(paint);
chrome.tabs.onUpdated.addListener((_, { url }) => url && paint());
