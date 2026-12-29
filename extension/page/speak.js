// SPDX-License-Identifier: GPL-3.0-only
// Reads the page aloud, sentence by sentence, and marks the sentence. Running
// it again stops it.
(() => {
  if (globalThis.reeforaSpeaking) return globalThis.reeforaSpeaking.close();

  /** Voices take a long time for longer ones. */
  const LONGEST = 260;
  const SPEEDS = [0.8, 1, 1.2, 1.5, 1.8, 2];
  const BLOCK = "p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, td, th, figcaption, dt, dd, div, section, article";
  const all = [];

  function collect(root) {
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let block = null;
    let text = "";
    let places = [];
    const point = at => {
      const place = places.findLast(p => p.from <= at) ?? places[0];
      return [place.node, Math.min(at - place.from, place.node.data.length)];
    };
    const add = (from, to) => {
      const words = text.slice(from, to);
      if (!/[\p{L}\p{N}]/u.test(words)) return;
      const range = new Range();
      range.setStart(...point(from + words.search(/\S/)));
      range.setEnd(...point(from + words.trimEnd().length));
      all.push({ text: words.replace(/\s+/g, " ").trim(), range });
    };
    const flush = () => {
      for (const { segment, index } of new Intl.Segmenter(undefined, { granularity: "sentence" }).segment(text)) {
        let from = index;
        const end = index + segment.length;
        while (end - from > LONGEST) {
          const piece = text.slice(from, from + LONGEST);
          const stop = Math.max(piece.lastIndexOf(", "), piece.lastIndexOf("; "), piece.lastIndexOf(": "));
          const cut = stop > 80 ? stop + 1 : piece.lastIndexOf(" ") > 0 ? piece.lastIndexOf(" ") : LONGEST;
          add(from, from + cut);
          from += cut;
        }
        add(from, end);
      }
      text = "";
      places = [];
    };
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const parent = n.parentElement;
      if (!parent || !n.data.trim() && !text || parent.closest(reeforaMainText.SKIP) || !parent.checkVisibility()) continue;
      const mine = parent.closest(BLOCK);
      if (mine !== block) flush();
      block = mine;
      places.push({ node: n, from: text.length });
      text += n.data;
    }
    flush();
  }

  const chosen = getSelection();
  const start = chosen?.rangeCount && !chosen.isCollapsed ? chosen.getRangeAt(0).cloneRange() : null;
  const main = reeforaMainText();
  collect(main && (!start || main.contains(start.startContainer)) ? main : document.body);
  let now = start
    ? all.findIndex(s => s.range.compareBoundaryPoints(Range.START_TO_END, start) > 0)
    : all.findIndex(s => s.range.getBoundingClientRect().bottom > 0);
  if (now < 0) now = 0;

  // The marked sentence

  const mark = new Highlight();
  CSS.highlights.set("reefora-speak", mark);
  const sheet = new CSSStyleSheet();
  sheet.replaceSync("::highlight(reefora-speak) { background-color: #ffd86b; color: #1b1c24; }");
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  function show() {
    mark.clear();
    const { range } = all[now];
    mark.add(range);
    const place = range.getBoundingClientRect();
    if (place.top < 60 || place.bottom > innerHeight - 110) {
      scrollTo({ top: scrollY + place.top - innerHeight / 3, behavior: "smooth" });
    }
  }

  // The small bar

  const box = document.createElement("div");
  const root = box.attachShadow({ mode: "closed" });
  root.innerHTML = `<style>
    :host { all: initial; position: fixed; z-index: 2147483647; left: 50%; bottom: 20px; translate: -50%; }
    div { display: flex; align-items: center; gap: 4px; padding: 6px; font: 13px/1 system-ui, sans-serif; color: #fff; background: #1c1d29; border: 1px solid #ffffff2b; border-radius: 16px; box-shadow: 0 8px 28px #0008; }
    button { display: grid; place-items: center; min-width: 36px; height: 36px; padding: 0 8px; font: inherit; color: inherit; background: none; border: 0; border-radius: 11px; cursor: pointer; }
    button:hover { background: #ffffff1f; }
    button.main { background: #4b58d8; }
    button:focus-visible { outline: 2px solid #a9b3ff; }
    svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.4; stroke-linecap: round; stroke-linejoin: round; }
    span { max-width: 300px; padding: 0 8px; line-height: 1.35; color: #c9cbdb; }
    span:empty, [hidden] { display: none; }
  </style><div role="group" aria-label="Read aloud">
    <button title="Sentence before"><svg viewBox="0 0 16 16"><path d="M10 3.500L5.500 8l4.500 4.500"/></svg></button>
    <button class="main"><svg viewBox="0 0 16 16"><path/></svg></button>
    <button title="Next sentence"><svg viewBox="0 0 16 16"><path d="M6 3.500L10.500 8L6 12.500"/></svg></button>
    <button title="Speed"></button><button title="Change the voice" hidden></button><span role="status"></span><button class="main" id="get" hidden>Get Amy (63 MB)</button>
    <button title="Stop"><svg viewBox="0 0 16 16"><path d="M4 4l8 8M12 4l-8 8"/></svg></button></div>`;
  const [before, middle, next, speed, who, get, stop] = root.querySelectorAll("button");
  const status = root.querySelector("span");
  let playing = true;
  let rate = 1;
  let voice = "amy";
  const VOICES = { amy: "Amy", browser: "Browser" };
  let changed = false;
  function paint() {
    middle.title = playing ? "Pause" : "Go on";
    middle.setAttribute("aria-label", middle.title);
    middle.querySelector("path").setAttribute("d", playing ? "M5.500 3.500v9M10.500 3.500v9" : "M5 3.500l7 4.500l-7 4.500z");
    speed.textContent = rate + "×";
  }

  // The voice

  let port = null;
  let number = 0;
  let closed = false;
  let language = document.documentElement.lang;
  async function connect() {
    if (port) return;
    await chrome.runtime.sendMessage({ player: true });
    if (port || closed) return;
    port = chrome.runtime.connect({ name: "speak" });
    port.onDisconnect.addListener(() => (port = null));
    port.onMessage.addListener(({ n, ended, error, by, offer, got, here, failed }) => {
      if (closed) return;
      if (got !== undefined) return void (status.textContent = `Fetching Amy: ${got}%`);
      if (failed) {
        status.textContent = failed;
        get.hidden = false;
        return;
      }
      if (here) {
        playing = true;
        paint();
        return void speak();
      }
      if (n !== number || closed) return;
      if (offer) {
        playing = false;
        status.textContent = "The natural voice Amy is fetched once, from huggingface.co.";
        get.hidden = false;
        return paint();
      }
      if (error) {
        playing = false;
        status.textContent = error;
        return paint();
      }
      if (by) {
        who.textContent = VOICES[by];
        status.textContent = "";
        get.hidden = true;
        changed = false;
      }
      if (!ended) return;
      if (now + 1 >= all.length) return close();
      now++;
      speak();
    });
  }
  async function speak() {
    show();
    const mine = ++number;
    await connect();
    if (mine !== number) return;
    port?.postMessage({ n: number, say: all[now].text, next: all[now + 1]?.text, language, voice, rate, wish: changed });
  }
  function close() {
    if (closed) return;
    closed = true;
    port?.disconnect();
    box.remove();
    CSS.highlights.delete("reefora-speak");
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter(s => s !== sheet);
    delete globalThis.reeforaSpeaking;
  }
  function move(by) {
    now = Math.max(0, Math.min(all.length - 1, now + by));
    playing = true;
    paint();
    speak();
  }
  before.onclick = e => e.isTrusted && move(-1);
  next.onclick = e => e.isTrusted && move(1);
  stop.onclick = e => e.isTrusted && close();
  middle.onclick = e => {
    if (!e.isTrusted) return;
    playing = !playing;
    paint();
    if (!playing) port?.postMessage({ pause: true });
    else if (port && !status.textContent) port.postMessage({ resume: true });
    else speak();
  };
  speed.onclick = e => {
    if (!e.isTrusted) return;
    rate = SPEEDS[(SPEEDS.indexOf(rate) + 1) % SPEEDS.length];
    chrome.storage.local.set({ rate });
    port?.postMessage({ rate });
    paint();
  };

  get.onclick = e => {
    if (!e.isTrusted) return;
    get.hidden = true;
    status.textContent = "Fetching Amy…";
    connect().then(() => port?.postMessage({ fetch: true }));
  };
  who.onclick = e => {
    if (!e.isTrusted) return;
    const names = Object.keys(VOICES);
    voice = names[(names.indexOf(voice) + 1) % names.length];
    chrome.storage.local.set({ voice });
    who.textContent = VOICES[voice];
    changed = playing = true;
    paint();
    speak();
  };

  globalThis.reeforaSpeaking = { close, get now() { return all[now]?.text; }, get count() { return all.length; } };
  document.documentElement.append(box);
  (async () => {
    ({ rate, voice } = await chrome.storage.local.get({ rate: 1, voice: "amy" }));
    if (!SPEEDS.includes(rate)) rate = 1;
    if (!VOICES[voice]) voice = "amy";
    paint();
    if (!all.length) {
      playing = false;
      paint();
      status.textContent = "There is no text to read here.";
      return;
    }
    const found = await chrome.i18n.detectLanguage(all.slice(now, now + 12).map(s => s.text).join(" "));
    if (found?.isReliable && found.languages[0]) language = found.languages[0].language;
    // Only English has more than one voice.
    who.hidden = language.slice(0, 2).toLowerCase() !== "en";
    speak();
  })();
})();
