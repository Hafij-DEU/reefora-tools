// SPDX-License-Identifier: GPL-3.0-only
const LABELS = { new: "New", improved: "Improved", fixed: "Fixed", removed: "Removed" };
const RELEASES = 4;
const NEW_FOR_MS = 3 * 24 * 60 * 60 * 1000;

const { version } = chrome.runtime.getManifest();
const { updatedAt = 0 } = await chrome.storage.local.get("updatedAt");
const { releases } = await (await fetch("changelog.json")).json();
const isNew = Date.now() - updatedAt < NEW_FOR_MS;
const day = new Intl.DateTimeFormat("en", { dateStyle: "long", timeZone: "UTC" });
const make = (name, look, text) => Object.assign(document.createElement(name), { className: look, textContent: text });

document.getElementById("version").textContent = `You have version ${version}. Click the Reefora button in the toolbar, or press Alt+Q, to open the tools.`;
const first = Math.max(0, releases.findIndex(r => r.version === version));
document.getElementById("releases").append(...releases.slice(first, first + RELEASES).map((release, i) => {
  const card = document.createElement("details");
  card.open = i === 0;
  const head = document.createElement("summary");
  head.append(make("b", "", `Version ${release.version}`), make("time", "", day.format(new Date(release.date))));
  const list = document.createElement("ul");
  list.append(...release.changes.map(({ type, text }) => {
    const item = document.createElement("li");
    const kind = make("span", "kind", LABELS[type]);
    kind.dataset.type = type;
    item.append(kind, make("p", "", text));
    if (i === 0 && isNew) item.append(make("span", "tag", "NEW"));
    return item;
  }));
  card.append(head, list);
  return card;
}));
