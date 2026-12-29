// SPDX-License-Identifier: GPL-3.0-only
// A question of Reefora's own in the corner of a page. The page cannot see into
// it or press its buttons.
globalThis.reeforaCard = (title, message, buttons) => {
  const box = document.createElement("div");
  const root = box.attachShadow({ mode: "closed" });
  root.innerHTML = `<style>
    :host { all: initial; position: fixed; z-index: 2147483647; top: 12px; right: 16px; }
    section { box-sizing: border-box; width: 372px; padding: 18px; font: 14px/1.4 system-ui, sans-serif; color: #fff; background: #1c1d29; border: 1px solid #ffffff2b; border-radius: 20px; box-shadow: 0 14px 44px #0009; }
    h2 { margin: 0 0 4px; font-size: 16px; }
    p { margin: 0; color: #c9cbdb; overflow-wrap: anywhere; }
    div { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; margin-top: 16px; }
    button { height: 38px; padding: 0 14px; font: inherit; color: #fff; background: #ffffff17; border: 0; border-radius: 12px; cursor: pointer; }
    button:hover { background: #ffffff2b; }
    button.main { font-weight: 600; background: #4b58d8; }
    button.apart { margin-right: auto; }
    button:focus-visible { outline: 2px solid #a9b3ff; outline-offset: 2px; }
  </style><section role="dialog" aria-labelledby="t"><h2 id="t"></h2><p role="status"></p><div></div></section>`;
  const [head, text, row] = ["h2", "p", "div"].map(name => root.querySelector(name));
  const card = {
    close: () => box.remove(),
    /** Shows a result in place of the question, and goes away. */
    say(title, message, ms) {
      head.textContent = title;
      text.textContent = message;
      row.remove();
      if (ms) setTimeout(card.close, ms);
    },
  };
  head.textContent = title;
  text.textContent = message;
  for (const [label, look, press] of buttons) {
    const button = document.createElement("button");
    button.textContent = label;
    button.className = look;
    button.onclick = e => e.isTrusted && press(card);
    row.append(button);
  }
  document.documentElement.append(box);
  return card;
};
