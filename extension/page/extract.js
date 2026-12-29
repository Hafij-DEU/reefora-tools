// SPDX-License-Identifier: GPL-3.0-only
// The article of a page for the reading view, as [name, attributes, parts].
(() => {
  const KEEP = new Set("H2 H3 H4 H5 H6 P UL OL LI BLOCKQUOTE PRE CODE FIGURE FIGCAPTION A EM STRONG B I SUB SUP BR HR TABLE THEAD TBODY TR TD TH".split(" "));
  const LINES = new Set("A EM STRONG B I SUB SUP CODE BR SPAN".split(" "));
  const web = href => (/^https?:/.test(href ?? "") ? href : null);
  const root = reeforaMainText();
  if (!root) return null;
  const title = (root.querySelector("h1") ?? document.querySelector("h1"))?.innerText.trim() || document.title;

  function parts(e) {
    const out = [];
    for (const n of e.childNodes) {
      if (n.nodeType === 3) {
        if (n.data.trim() || (n.data && out.length)) out.push(e.closest("pre") ? n.data : n.data.replace(/\s+/g, " "));
      } else if (n.nodeType === 1 && !n.matches(reeforaMainText.SKIP)) {
        if (n.localName !== "br" && n.localName !== "img" && !n.checkVisibility()) continue;
        out.push(...one(n));
      }
    }
    return out;
  }
  function one(e) {
    if (e.localName === "h1") return e.innerText.trim() === title ? [] : [["h2", {}, parts(e)]];
    if (e.localName === "img") {
      const src = web(e.currentSrc || e.src);
      // Not the small signs.
      return src && Math.max(e.naturalWidth, e.width) >= 120 ? [["img", { src, alt: e.alt }, []]] : [];
    }
    const inside = parts(e);
    if (!KEEP.has(e.tagName)) {
      const loose = inside.some(p => (typeof p === "string" ? p.trim() : LINES.has(p[0].toUpperCase())));
      const blocks = inside.some(p => typeof p !== "string" && !LINES.has(p[0].toUpperCase()));
      return loose && !blocks && !LINES.has(e.tagName) ? [["p", {}, inside]] : inside;
    }
    if (!inside.length && !/^(BR|HR)$/.test(e.tagName)) return [];
    const href = e.localName === "a" && web(e.href);
    return [[e.localName, href ? { href } : {}, inside]];
  }
  const by = document.querySelector("meta[name=author]")?.content ?? "";
  return { title, by, site: location.hostname.replace(/^www\./, ""), language: document.documentElement.lang, parts: parts(root) };
})();
