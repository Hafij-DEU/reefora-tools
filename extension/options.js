// SPDX-License-Identifier: GPL-3.0-only
import { amy } from "./voice/amy.js";

const $ = id => document.getElementById(id);
const local = chrome.storage.local;

async function paint() {
  const set = await local.get({ englishOn: true, noAsking: false, to: "en", voice: "amy", english: {}, aiLive: false, aiNot: [] });
  for (const id of ["englishOn", "noAsking", "aiLive"]) $(id).ariaChecked = String(set[id]);
  $("to").value = set.to;
  $("voice").value = set.voice === "browser" ? "browser" : "amy";
  const row = (site, words, forget) => {
    const row = document.createElement("button");
    row.className = "row";
    const text = document.createElement("span");
    const about = document.createElement("small");
    about.textContent = `${words}. Click to forget.`;
    text.append(site, about);
    row.append(text);
    row.onclick = forget;
    return row;
  };
  const rows = [
    ...Object.entries(set.english).sort().map(([site, choice]) => row(site, choice === "original" ? "Stays as it is" : "Always translated", async () => {
      const { english } = await local.get({ english: {} });
      delete english[site];
      await local.set({ english });
    })),
    ...set.aiNot.toSorted().map(site => row(site, "No Live for the AI", async () => {
      const { aiNot } = await local.get({ aiNot: [] });
      await local.set({ aiNot: aiNot.filter(s => s !== site) });
    })),
  ];
  if (!rows.length) {
    const none = document.createElement("div");
    none.className = "row";
    none.textContent = "None yet.";
    rows.push(none);
  }
  $("sites").replaceChildren(...rows);
}
for (const id of ["englishOn", "noAsking", "aiLive"]) $(id).onclick = () => local.set({ [id]: $(id).ariaChecked !== "true" });
for (const id of ["to", "voice"]) $(id).onchange = () => local.set({ [id]: $(id).value });
chrome.storage.onChanged.addListener(paint);
paint();

$("keys").onclick = () => chrome.tabs.create({ url: "chrome://extensions/shortcuts" });

let port = null;
async function player() {
  port?.disconnect();
  await chrome.runtime.sendMessage({ player: true });
  port = chrome.runtime.connect({ name: "speak" });
  port.onMessage.addListener(({ ended, error, offer, got, here, failed }) => {
    if (got !== undefined) $("helper").textContent = `Fetching Amy: ${got}%`;
    if (failed || error) $("helper").textContent = failed ?? error;
    if (offer) $("helper").textContent = "Get the voice Amy first.";
    if (here || failed) showVoice(failed);
    if (ended || error || offer || here || failed) port?.disconnect();
  });
  return port;
}
async function showVoice(failed) {
  const here = !!(await amy());
  $("get").hidden = here;
  if (!failed) $("helper").textContent = here ? "Amy is ready. She speaks on this computer, also offline." : "";
}
showVoice();
$("get").onclick = async () => {
  $("get").hidden = true;
  $("helper").textContent = "Fetching Amy…";
  (await player()).postMessage({ fetch: true });
};
$("try").onclick = async () => (await player()).postMessage({ n: 1, say: "Hello. This is how I read a page to you.", language: "en", voice: $("voice").value, rate: 1 });
