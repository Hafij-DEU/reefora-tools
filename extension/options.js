// SPDX-License-Identifier: GPL-3.0-only
const $ = id => document.getElementById(id);
const local = chrome.storage.local;

async function paint() {
  const set = await local.get({ englishOn: true, noAsking: false, to: "en", voice: "amy", english: {}, aiLive: false, aiNot: [] });
  for (const id of ["englishOn", "noAsking", "aiLive"]) $(id).ariaChecked = String(set[id]);
  for (const id of ["to", "voice"]) $(id).value = set[id];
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

const ready = await fetch("http://127.0.0.1:47831/ready", { method: "POST" }).then(r => r.ok, () => false);
$("helper").textContent = ready ? "Natural voices are ready." : "The browser’s own voice is used. Amy and Ryan need the voice helper, see github.com/Hafij-DEU/reefora-tools.";

let port = null;
$("try").onclick = async () => {
  port?.disconnect();
  await chrome.runtime.sendMessage({ player: true });
  port = chrome.runtime.connect({ name: "speak" });
  port.onMessage.addListener(({ ended, error }) => {
    if (error) $("helper").textContent = error;
    if (ended || error) port?.disconnect();
  });
  port.postMessage({ n: 1, say: "Hello. This is how I read a page to you.", language: "en", voice: $("voice").value, rate: 1 });
};
