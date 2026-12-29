// SPDX-License-Identifier: GPL-3.0-only
/** Where the voice comes from, and what is right for it. */
const FROM = "https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/en/en_US/amy/medium/en_US-amy-medium.onnx";
const SIZE = 63201294;
const SUM = "b3a6e47b57b8c7fbe6a0ce2518161a50f59a9cdd8a50835c02cb02bdd6206c18";
const shelf = () => caches.open("voice");

/** The voice on this computer, as a Response, or undefined. */
export const amy = async () => (await shelf()).match(FROM);

/** Fetches it, checks it and keeps it. */
export async function fetchAmy(progress) {
  const reply = await fetch(FROM, { credentials: "omit", referrerPolicy: "no-referrer" });
  if (!reply.ok) throw new Error(`The website of the voice answered ${reply.status}.`);
  const all = new Uint8Array(SIZE);
  let at = 0;
  for await (const part of reply.body) {
    if (at + part.length > SIZE) throw new Error("The voice is not the right one.");
    all.set(part, at);
    at += part.length;
    progress(Math.floor((100 * at) / SIZE));
  }
  const sum = [...new Uint8Array(await crypto.subtle.digest("SHA-256", all))].map(b => b.toString(16).padStart(2, "0")).join("");
  if (sum !== SUM) throw new Error("The voice did not arrive complete. Try again.");
  await (await shelf()).put(FROM, new Response(all));
}
