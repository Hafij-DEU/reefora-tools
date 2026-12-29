// SPDX-License-Identifier: GPL-3.0-only
// In an AI website that is shown in the panel: puts a page into the box for the
// question. It never sends it.
(() => {
  const PANEL = `chrome-extension://${chrome.runtime.id}`;
  if (window === top || parent !== top || location.ancestorOrigins[0] !== PANEL) return;
  const BOXES = "rich-textarea .ql-editor[contenteditable='true'], #prompt-textarea, div.ProseMirror[contenteditable='true'], #userInput, #ask-input, #chat-input, div[contenteditable='true'][role='textbox'], textarea:not([readonly]):not([disabled]), [contenteditable='true']";
  // For Live. Only what the user does counts: these websites also take the keyboard by themselves.
  let told = false;
  for (const kind of ["pointerdown", "keydown"]) {
    addEventListener(kind, e => {
      if (!e.isTrusted || told) return;
      told = true;
      chrome.runtime.sendMessage({ wentToAi: true }).catch(() => {});
    }, true);
  }
  addEventListener("blur", () => (told = false));

  addEventListener("message", ({ origin, source, data }) => {
    if (origin !== PANEL || typeof data?.reeforaPage !== "string") return;
    // Not the hidden fields of a check for humans.
    const box = [...document.querySelectorAll(BOXES)].find(e => e.getClientRects().length && e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !/^(cf-|g-recaptcha|h-captcha)/.test(e.name ?? ""));
    if (box) {
      // What the user has written after the page stays.
      const old = "value" in box ? box.value : box.innerText;
      const at = old.lastIndexOf(data.end);
      const own = (at < 0 ? old : old.slice(at + data.end.length)).trim();
      box.focus();
      document.execCommand("selectAll");
      document.execCommand("insertText", false, data.reeforaPage + own);
    }
    const now = box && ("value" in box ? box.value : box.innerText);
    source.postMessage({ reeforaDone: !!now?.includes(data.end) }, PANEL);
  });
})();
