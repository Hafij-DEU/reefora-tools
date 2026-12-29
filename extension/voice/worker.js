// SPDX-License-Identifier: GPL-3.0-only
// Makes the sound of a sentence with a voice of Piper: text, phonemes, sound.
import * as ort from "./ort.wasm.min.mjs";
import { phonemize } from "./phonemizer.js";
import { amy } from "./amy.js";

const RATE = 22050;
/** How lively, how slow, and how uneven it speaks, as its makers set it. */
const SCALES = [0.667, 1, 0.8];
const PAUSE = 0.2;

ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = new URL("./", import.meta.url).href;

const ready = (async () => {
  const [voice, ids] = await Promise.all([amy(), fetch("phonemes.json").then(r => r.json())]);
  if (!voice) throw new Error("The voice is not here.");
  return { ids, session: await ort.InferenceSession.create(await voice.arrayBuffer(), { executionProviders: ["wasm"] }) };
})();

async function phonemes(text) {
  let out = "";
  // Marks at the end of words are for the voice, the rest is for the phonemizer.
  for (const part of text.split(/([,.;:!?]+(?=\s|$)|[()"“”—–…]+)/u)) {
    const mark = part.match(/^[,.;:!?—–…]/u)?.[0];
    if (mark) out = out.trimEnd() + (/[—–]/.test(mark) ? "," : mark === "…" ? "." : mark) + " ";
    else if (/[\p{L}\p{N}]/u.test(part)) out += (await phonemize(part.trim(), "en-us")).join(" ") + " ";
  }
  return out.trim().normalize("NFD");
}

function wave(samples) {
  const length = samples.length + Math.round(RATE * PAUSE);
  const view = new DataView(new ArrayBuffer(44 + length * 2));
  const word = (at, text) => [...text].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  word(0, "RIFF");
  view.setUint32(4, 36 + length * 2, true);
  word(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  word(36, "data");
  view.setUint32(40, length * 2, true);
  let loud = 0.01;
  for (const s of samples) loud = Math.max(loud, Math.abs(s));
  samples.forEach((s, i) => view.setInt16(44 + i * 2, (s / loud) * 32767, true));
  return new Blob([view.buffer], { type: "audio/wav" });
}

async function say(text) {
  const { ids, session } = await ready;
  const line = [...ids["^"], ...ids._];
  for (const p of await phonemes(text)) if (ids[p]) line.push(...ids[p], ...ids._);
  line.push(...ids.$);
  const { output } = await session.run({
    input: new ort.Tensor("int64", BigInt64Array.from(line, BigInt), [1, line.length]),
    input_lengths: new ort.Tensor("int64", BigInt64Array.of(BigInt(line.length)), [1]),
    scales: new ort.Tensor("float32", Float32Array.from(SCALES), [3]),
  });
  return wave(output.data);
}

let last = Promise.resolve();
onmessage = ({ data: { id, text } }) => {
  last = last.then(() => say(text)).then(sound => postMessage({ id, sound }), e => postMessage({ id, error: String(e?.message ?? e) }));
};
