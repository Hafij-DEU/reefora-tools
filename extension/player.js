// SPDX-License-Identifier: GPL-3.0-only
// Plays the voice. Amy speaks in this browser itself (voice/), others come from
// the browser or the system.
import { amy, fetchAmy } from "./voice/amy.js";

/** Without a reader it closes itself, to give its memory back. */
const REST_MS = 30000;

const sound = new Audio();
sound.preservesPitch = true;
let reader = null;
let rest = setTimeout(() => close(), REST_MS);
const ready = new Map();

let maker = null;
let number = 0;
const waiting = new Map();
/** The sound of a sentence. */
function natural(text) {
  if (!maker) {
    maker = new Worker("voice/worker.js", { type: "module" });
    maker.onmessage = ({ data: { id, sound, error } }) => {
      if (error) console.warn(error);
      waiting.get(id)?.(sound ?? null);
      waiting.delete(id);
    };
    maker.onerror = () => {
      waiting.forEach(done => done(null));
      waiting.clear();
      maker = null;
      ready.clear();
    };
  }
  if (!ready.has(text)) {
    const id = ++number;
    ready.set(text, new Promise(done => waiting.set(id, done)));
    maker.postMessage({ id, text });
    while (ready.size > 4) ready.delete(ready.keys().next().value);
  }
  return ready.get(text);
}

async function voices() {
  if (!speechSynthesis.getVoices().length) {
    await new Promise(done => {
      speechSynthesis.onvoiceschanged = done;
      setTimeout(done, 1200);
    });
  }
  return speechSynthesis.getVoices();
}

function quiet() {
  sound.pause();
  sound.onended = sound.onerror = null;
  if (sound.src) URL.revokeObjectURL(sound.src);
  sound.removeAttribute("src");
  speechSynthesis.cancel();
}

async function say(port, { n, say: text, next, language, voice, rate, wish }) {
  quiet();
  port.n = n;
  const answer = more => port === reader && port.n === n && port.postMessage({ n, ...more });
  const code = (language || "en").slice(0, 2).toLowerCase();
  const wanted = code === "en" && voice !== "browser";
  const here = wanted && !!(await amy());
  if (port !== reader || port.n !== n) return;
  if (here) {
    const data = await natural(text);
    if (port !== reader || port.n !== n) return;
    if (data) {
      if (next) natural(next);
      sound.src = URL.createObjectURL(data);
      sound.playbackRate = sound.defaultPlaybackRate = rate;
      sound.onended = () => answer({ ended: true });
      sound.onerror = () => answer({ error: "The voice could not be played." });
      if (!port.paused) await sound.play().catch(e => e.name !== "AbortError" && answer({ error: "The voice could not be played." }));
      return answer({ started: true, by: "amy" });
    }
  }
  const all = await voices();
  if (port !== reader || port.n !== n) return;
  if (wanted && !here && (wish || !all.some(v => /^en/i.test(v.lang)))) return answer({ offer: true });
  const mine = all.find(v => v.lang.slice(0, 2).toLowerCase() === code);
  if (!mine) {
    const name = new Intl.DisplayNames("en", { type: "language" }).of(code);
    return answer({ error: code === "en" ? "This browser has no voice of its own. Choose Amy." : `This browser has no voice for ${name}.` });
  }
  const words = new SpeechSynthesisUtterance(text);
  words.voice = mine;
  words.lang = mine.lang;
  words.rate = rate;
  words.onend = () => answer({ ended: true });
  words.onerror = e => !/canceled|interrupted/.test(e.error) && answer({ error: "The voice could not be played." });
  speechSynthesis.speak(words);
  answer({ started: true, by: "browser" });
}

/** Fetches Amy. It goes on when the reader is closed. */
let getting = null;
async function get(port) {
  const tell = more => port === reader && port.postMessage(more);
  try {
    let last = -1;
    getting ??= fetchAmy(done => {
      if (done !== last) reader?.postMessage({ got: (last = done) });
    }).finally(() => (getting = null));
    await getting;
    tell({ here: true });
  } catch (e) {
    tell({ failed: e?.message ?? "The voice could not be fetched." });
  }
  if (!reader) sleep();
}
function sleep() {
  clearTimeout(rest);
  if (!getting) rest = setTimeout(() => close(), REST_MS);
}

chrome.runtime.onConnect.addListener(port => {
  if (port.name !== "speak") return;
  clearTimeout(rest);
  reader?.disconnect();
  quiet();
  reader = port;
  port.onMessage.addListener(message => {
    if (port !== reader) return;
    if (message.fetch) get(port);
    else if (message.say) {
      port.paused = false;
      say(port, message);
    } else if (message.pause) {
      port.paused = true;
      sound.pause();
      speechSynthesis.pause();
    } else if (message.resume) {
      port.paused = false;
      if (sound.src) sound.play().catch(() => {});
      speechSynthesis.resume();
    } else if (message.rate) sound.playbackRate = message.rate;
  });
  port.onDisconnect.addListener(() => {
    if (port !== reader) return;
    reader = null;
    quiet();
    ready.clear();
    sleep();
  });
});
