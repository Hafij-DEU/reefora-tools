// SPDX-License-Identifier: GPL-3.0-only
const article = document.getElementById("reefora-article");
const local = chrome.storage.local;
const key = "view:" + location.hash.slice(1);
const { [key]: page } = await chrome.storage.session.get(key);
const { id } = await chrome.tabs.getCurrent();

const NAMES = /^(h[2-6]|p|ul|ol|li|blockquote|pre|code|figure|figcaption|a|em|strong|b|i|sub|sup|br|hr|table|thead|tbody|tr|td|th|img)$/;
const web = href => /^https?:/.test(href ?? "");
function build(part) {
  if (typeof part === "string") return part;
  const [name, { href, src, alt }, parts] = part;
  if (!NAMES.test(name)) return "";
  const e = document.createElement(name);
  if (name === "a" && web(href)) Object.assign(e, { href, rel: "noreferrer" });
  if (name === "img" && web(src)) Object.assign(e, { src, alt, referrerPolicy: "no-referrer" });
  e.append(...parts.map(build));
  return e;
}
if (page) {
  document.title = page.title;
  if (page.language) article.lang = page.language;
  article.querySelector("h1").textContent = page.title;
  document.getElementById("by").textContent = [page.by, page.site].filter(Boolean).join(" · ");
  article.append(...page.parts.map(build));
} else {
  article.querySelector("h1").textContent = "This page is not here any more";
  document.getElementById("by").textContent = "Go back, and open the reading view again.";
}

let { size } = await local.get({ size: 19 });
function resize(by) {
  size = Math.min(32, Math.max(14, size + by));
  document.documentElement.style.setProperty("--size", size + "px");
  if (by) local.set({ size });
}
resize(0);

async function speak() {
  for (const file of ["page/main-text.js", "page/speak.js"]) {
    await new Promise(done => {
      const script = Object.assign(document.createElement("script"), { src: file, onload: done });
      document.head.append(script);
      script.remove();
    });
  }
}
document.getElementById("back").onclick = () => (page ? location.assign(page.url) : history.back());
document.getElementById("less").onclick = () => resize(-1);
document.getElementById("more").onclick = () => resize(1);
document.getElementById("speak").onclick = speak;
document.getElementById("print").onclick = () => print();
chrome.runtime.onMessage.addListener((message, _, reply) => {
  if (message?.readHere === id) speak();
  else if (message?.printHere === id) setTimeout(print);
  else return;
  reply(true);
});
