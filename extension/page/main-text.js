// SPDX-License-Identifier: GPL-3.0-only
// Finds the part of a page that people come to read.
globalThis.reeforaMainText = () => {
  const own = document.getElementById("reefora-article");
  if (own) return own;
  const scores = new Map();
  const add = (e, n) => e && scores.set(e, (scores.get(e) ?? 0) + n);
  for (const p of document.querySelectorAll("p, li > p, blockquote, pre")) {
    const length = p.textContent.trim().length;
    if (length < 40 || p.closest(reeforaMainText.SKIP) || !p.checkVisibility()) continue;
    add(p.parentElement, length);
    add(p.parentElement?.parentElement, length / 2);
    add(p.parentElement?.parentElement?.parentElement, length / 4);
  }
  let best = null;
  let most = 400;
  for (const [e, n] of scores) if (n > most) [best, most] = [e, n];
  if (!best) return null;
  const around = best.closest("article, main, [role=main]");
  // Not a list of many articles.
  return around && around.querySelectorAll("article").length < 2 ? around : best;
};
reeforaMainText.SKIP = "nav, aside, footer, form, dialog, script, style, noscript, template, button, select, textarea, [hidden], [aria-hidden=true], [role=navigation], [role=complementary], .navbox, .mw-editsection, .reference, .reflist, .infobox, .sidebar, .noprint, .share, .social, .related, .comments, #comments, .newsletter, .advert, .ads, .cookie, .toc, #toc";
