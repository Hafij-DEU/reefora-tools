// SPDX-License-Identifier: GPL-3.0-only
// Websites in English. When a page is in another language, its own English
// version is opened. When there is none, it can be translated in place. The
// user's choice for a website is kept in english { host: "original" | "translate" }.
(() => {
  if (self !== top || !(document.documentElement instanceof HTMLHtmlElement)) return;
  const host = location.hostname;
  const local = chrome.storage.local;
  const DEFAULTS = { englishOn: true, noAsking: false, to: "en" };
  let to = DEFAULTS.to;
  const choice = async () => (await local.get({ english: {} })).english[host];
  async function choose(value, site = host) {
    const { english } = await local.get({ english: {} });
    if (value) english[site] = value;
    else delete english[site];
    await local.set({ english });
  }

  // Which language?

  const isEnglish = code => /^en\b/i.test(code ?? "");
  const isWanted = code => (code ?? "").slice(0, 2).toLowerCase() === to.slice(0, 2);
  const nameOf = code => {
    try {
      return new Intl.DisplayNames("en", { type: "language" }).of(code);
    } catch {
      return code; // Not a known code.
    }
  };
  async function foreign() {
    const written = document.documentElement.lang || document.querySelector("meta[http-equiv=content-language i]")?.content;
    // The page is in English, only what people wrote in it may not be.
    if (isWanted(written)) return null;
    const text = (document.body?.innerText ?? "").slice(0, 4000);
    const found = text.length > 80 ? await chrome.i18n.detectLanguage(text) : null;
    const [first] = found?.languages ?? [];
    if (found?.isReliable && first) return isWanted(first.language) ? null : first.language;
    return written ? written.toLowerCase() : null;
  }

  // The website's own English version

  const web = href => {
    try {
      const u = new URL(href, location.href);
      return /^https?:$/.test(u.protocol) ? u : null;
    } catch {
      return null;
    }
  };
  const other = u => u && u.href.split("#")[0] !== location.href.split("#")[0];
  const family = name => name.split(".").slice(-2).join(".");
  // English for the same country first: other countries' pages may send back.
  const country = () => (document.documentElement.lang.match(/[-_]([a-z]{2})$/i) ?? location.pathname.match(/^\/[a-z]{2}[-_]([a-z]{2})(\/|$)/i))?.[1].toLowerCase();
  const rank = code => ["en-" + country(), "en", "en-us", "en-gb", "en-int"].indexOf(code.toLowerCase().replace("_", "-")) + 1 || 9;
  function englishVersion() {
    const known = [...document.querySelectorAll("link[rel~=alternate][hreflang], a[hreflang]")]
      .filter(e => isEnglish(e.hreflang) && !/rss|atom|json/.test(e.type))
      .sort((a, b) => (a.localName === "a") - (b.localName === "a") || rank(a.hreflang) - rank(b.hreflang))
      .map(e => web(e.href));
    // The page says itself that it is the English one.
    if (known.some(u => u && !other(u))) return null;
    const first = known.find(other);
    if (first) return first;
    // A link that says "English". From a page inside the website it may only
    // lead to the same page, not back to the front.
    const parts = u => u.pathname.split("/").filter(Boolean);
    const here = parts(location);
    for (const a of document.querySelectorAll("a[href]")) {
      if (!/^\s*(en|eng|english|in english|english version)\s*$/i.test(a.textContent || a.title || "")) continue;
      const u = web(a.href);
      if (!other(u) || family(u.hostname) !== family(host)) continue;
      if (here.length <= 1 || parts(u).at(-1) === here.at(-1)) return u;
    }
    return null;
  }

  // /tr/page is often /en/page too, without saying so.
  async function guessed(language) {
    const [, code] = location.pathname.match(/^\/([a-z]{2}(?:[-_][a-z]{2})?)(?:\/|$)/i) ?? [];
    if (!code || code.slice(0, 2).toLowerCase() !== language.slice(0, 2).toLowerCase()) return null;
    const tail = location.pathname.slice(1 + code.length) + location.search;
    for (const name of code.length > 2 ? ["en" + code.slice(2), "en"] : ["en"]) {
      const reply = await fetch(`/${name}${tail}`, { signal: AbortSignal.timeout(5000) }).catch(() => null);
      if (!reply?.ok || !/^text\/html/.test(reply.headers.get("content-type") ?? "")) continue;
      const u = new URL(reply.url);
      if (!u.pathname.startsWith(`/${name}`)) continue;
      if (/<html[^>]*\slang=["']?en\b/i.test((await reply.text()).slice(0, 5000))) return u;
    }
    return null;
  }

  // Translation

  const SKIP = "script, style, noscript, textarea, code, pre, svg, [translate=no], .notranslate, [contenteditable=''], [contenteditable=true]";
  const texts = new Map();
  let shown = false;
  let watcher = null;
  let failed = false;

  function collect(root) {
    const found = [];
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = root.nodeType === 3 ? root : walk.nextNode(); node; node = root.nodeType === 3 ? null : walk.nextNode()) {
      const known = texts.get(node);
      if (known && (node.data === known.english || node.data === known.original)) continue;
      if (!/\p{L}{2}/u.test(node.data) || node.parentElement?.closest(SKIP)) continue;
      found.push(node);
    }
    return found;
  }
  async function translate(nodes) {
    const groups = [];
    let size = Infinity;
    for (const node of nodes) {
      const { length } = node.data;
      if (length > 4500) continue;
      if (size + length > 4500 || groups.at(-1).length === 80) {
        groups.push([]);
        size = 0;
      }
      groups.at(-1).push(node);
      size += length;
    }
    const work = async () => {
      for (let group; (group = groups.shift()); ) {
        const originals = group.map(n => n.data);
        const reply = await chrome.runtime.sendMessage({ translate: originals.map(t => t.trim()), to }).catch(() => null);
        if (!reply?.ok) {
          failed = true;
          return;
        }
        group.forEach((node, i) => {
          if (node.data !== originals[i]) return;
          const [before] = originals[i].match(/^\s*/);
          const [after] = originals[i].match(/\s*$/);
          texts.set(node, { original: originals[i], english: before + reply.texts[i] + after });
          if (shown) node.data = texts.get(node).english;
        });
      }
    };
    await Promise.all([work(), work(), work()]);
  }
  function show(english) {
    shown = english;
    for (const [node, t] of texts) {
      if (!node.isConnected) texts.delete(node);
      else if (node.data === t.original || node.data === t.english) node.data = english ? t.english : t.original;
    }
    paintSwitch();
  }
  async function start() {
    failed = false;
    show(true);
    await translate(collect(document.body));
    if (failed && !texts.size) {
      show(false);
      bar?.remove();
      bar = null;
      reeforaCard("Not translated", "The translation service did not answer. Try again later.", [["OK", "main", card => card.close()]]);
      return;
    }
    if (watcher) return;
    let timer = 0;
    watcher = new MutationObserver(() => {
      if (timer || !shown) return;
      timer = setTimeout(() => {
        timer = 0;
        if (shown) translate(collect(document.body));
      }, 700);
    });
    watcher.observe(document.body, { childList: true, characterData: true, subtree: true });
  }

  // The switch in the corner while a page is translated

  let bar = null;
  let buttons = [];
  function paintSwitch() {
    if (!bar) {
      bar = document.createElement("div");
      const root = bar.attachShadow({ mode: "closed" });
      root.innerHTML = `<style>
        :host { all: initial; position: fixed; z-index: 2147483646; left: 16px; bottom: 16px; }
        div { display: flex; gap: 4px; padding: 4px; font: 13px/1 system-ui, sans-serif; background: #1c1d29; border: 1px solid #ffffff2b; border-radius: 14px; box-shadow: 0 8px 28px #0008; }
        button { height: 30px; padding: 0 12px; font: inherit; color: #c9cbdb; background: none; border: 0; border-radius: 10px; cursor: pointer; }
        button:hover { color: #fff; }
        button[aria-pressed=true] { color: #fff; font-weight: 600; background: #4b58d8; }
        button:focus-visible { outline: 2px solid #a9b3ff; }
      </style><div role="group" aria-label="Language of this page"><button></button><button>Original</button><button aria-label="Hide" title="Hide">×</button></div>`;
      buttons = [...root.querySelectorAll("button")];
      buttons[0].textContent = nameOf(to);
      buttons[0].onclick = e => e.isTrusted && show(true);
      buttons[1].onclick = e => e.isTrusted && show(false);
      buttons[2].onclick = e => e.isTrusted && bar.remove();
    }
    buttons[0].setAttribute("aria-pressed", shown);
    buttons[1].setAttribute("aria-pressed", !shown);
    if (!bar.isConnected) document.documentElement.append(bar);
  }

  // What to do

  function openEnglish(url) {
    // Once for each page, for websites that send the browser back.
    const key = "reefora-english:" + location.pathname + location.search;
    try {
      if (sessionStorage.getItem(key)) return false;
      sessionStorage.setItem(key, "1");
    } catch {
      return false;
    }
    chrome.runtime.sendMessage({ leaving: location.href }).catch(() => {});
    location.replace(url.href);
    return true;
  }
  function offer(language) {
    reeforaCard("Translate this page?", `It is in ${nameOf(language)}, and has no ${nameOf(to)} version. To translate, its text is sent to Google Translate.`, [
      ["Keep original", "apart", card => (card.close(), choose("original"))],
      ["Always here", "", card => (card.close(), choose("translate"), start())],
      ["Translate", "main", card => (card.close(), start())],
    ]);
  }
  async function run(asked) {
    const set = await local.get(DEFAULTS);
    // By itself it is about English, the button about the chosen language.
    to = asked ? set.to : "en";
    if (!asked && !set.englishOn) return;
    const language = await foreign();
    if (!language) return asked ? start() : undefined;
    const wanted = await choice();
    if (wanted === "original") return;
    // Websites are only asked for their English version.
    let url = to === "en" ? englishVersion() : null;
    if (!url && to === "en") {
      // Some pages add their links late.
      await new Promise(done => setTimeout(done, 1200));
      url = englishVersion() ?? (await guessed(language));
    }
    if (url && openEnglish(url)) return;
    if (asked || wanted === "translate" || set.noAsking) return start();
    if ((document.body?.innerText ?? "").length > 200) offer(language);
  }

  // From the right-click menu
  chrome.runtime.onMessage.addListener(message => {
    if (!message?.translatePage) return;
    if (texts.size) show(!shown);
    else choice().then(async c => {
      if (c === "original") await choose(null);
      run(true);
    });
  });

  // This is the English version that was opened instead of another page.
  chrome.runtime.sendMessage({ cameFrom: true }).then(from => {
    if (!from) return;
    const card = reeforaCard("Opened in English", `${new URL(from).hostname} has an English version.`, [
      ["Go back", "apart", async card => {
        card.close();
        await choose("original", new URL(from).hostname);
        location.href = from;
      }],
      ["OK", "main", card => card.close()],
    ]);
    setTimeout(card.close, 7000);
  }, () => {});

  const again = performance.getEntriesByType("navigation")[0]?.type === "back_forward";
  // Pages that build themselves need a moment to have a text.
  if (!again) setTimeout(run, 400);
})();
