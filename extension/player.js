// SPDX-License-Identifier: GPL-3.0-only
// Plays the voice. Natural voices come from the Reefora voice helper on this
// computer, others from the browser.

const HELPER = "http://127.0.0.1:47831/say/";
/** Without a reader it closes itself, to give its memory back. */
const REST_MS = 30000;

const sound = new Audio();
sound.preservesPitch = true;
let reader = null;
let rest = setTimeout(() => close(), REST_MS);
const ready = new Map();

/** The sound of a sentence, or null when the helper is not there. */
function natural(text, voice) {
  const key = voice + "\n" + text;
  if (!ready.has(key)) {
    ready.set(key, fetch(HELPER + voice, { method: "POST", body: text }).then(r => (r.ok ? r.blob() : null), () => null));
    while (ready.size > 4) ready.delete(ready.keys().next().value);
  }
  return ready.get(key);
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

async function say(port, { n, say: text, next, language, voice, rate }) {
  quiet();
  port.n = n;
  const answer = more => port === reader && port.n === n && port.postMessage({ n, ...more });
  const code = (language || "en").slice(0, 2).toLowerCase();
  if (code === "en" && voice !== "browser") {
    const data = await natural(text, voice);
    if (port !== reader || port.n !== n) return;
    if (data) {
      if (next) natural(next, voice);
      sound.src = URL.createObjectURL(data);
      sound.playbackRate = sound.defaultPlaybackRate = rate;
      sound.onended = () => answer({ ended: true });
      sound.onerror = () => answer({ error: "The voice could not be played." });
      if (!port.paused) await sound.play().catch(e => e.name !== "AbortError" && answer({ error: "The voice could not be played." }));
      return answer({ started: true, by: voice });
    }
  }
  const all = await voices();
  if (port !== reader || port.n !== n) return;
  const mine = all.find(v => v.lang.slice(0, 2).toLowerCase() === code);
  if (!mine) {
    const name = new Intl.DisplayNames("en", { type: "language" }).of(code);
    return answer({ error: code === "en" ? "No voice found. See Options for the natural voices." : `This browser has no voice for ${name}.` });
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

chrome.runtime.onConnect.addListener(port => {
  if (port.name !== "speak") return;
  clearTimeout(rest);
  reader?.disconnect();
  quiet();
  reader = port;
  port.onMessage.addListener(message => {
    if (port !== reader) return;
    if (message.say) {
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
    rest = setTimeout(() => close(), REST_MS);
  });
});
