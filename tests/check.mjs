// SPDX-License-Identifier: GPL-3.0-only
// Tries the extension in a real browser with an empty profile and no sound.
// usage: node tests/check.mjs WORK_DIR BROWSER [ARGS…]   (AMY=file.onnx: use this voice instead of fetching it)
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, writeFileSync, rmSync, cpSync, readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const [work, program, ...args] = process.argv.slice(2);
const home = join(dirname(fileURLToPath(import.meta.url)), "..");
const ID = readFileSync(join(home, "packaging/EXTENSION_ID"), "utf8").trim();
rmSync(work, { recursive: true, force: true });
const [profile, downloads, copy] = ["profile", "downloads", "extension"].map(n => join(work, n));
[profile, downloads].forEach(d => mkdirSync(d, { recursive: true }));
mkdirSync(join(profile, "Default"));
writeFileSync(join(profile, "Default/Preferences"), JSON.stringify({ download: { default_directory: downloads, prompt_for_download: false } }));
cpSync(join(home, "extension"), copy, { recursive: true });
const wait = ms => new Promise(r => setTimeout(r, ms));
let failed = 0;
const step = (name, good, more = "") => {
  if (!good) failed++;
  console.log(good ? "PASS" : "FAIL", name, more === "" ? "" : JSON.stringify(more)?.slice(0, 300));
};

// Pages
const P = "The sea is calm in the morning, and the fishermen leave the harbour before the sun is up. They come back at noon with their boats full.";
const article = `<!doctype html><html lang=en><meta charset=utf-8><title>Life: by/the sea</title><body><nav><a href=/x>Menu words that nobody wants to read</a></nav><header style="position:sticky;top:0;height:50px;background:red">Bar</header><article><h1>Life by the sea</h1>${Array.from({ length: 30 }, (_, i) => `<p>Part ${i + 1}. ${P} <a href="/more" onclick="alert(1)">More</a></p>`).join("")}<img src="/pic.svg" width=300 height=200><script>window.bad=1</script></article></body>`;
const tr = "Deniz kıyısında yaşayan insanlar her sabah erkenden kalkar ve balık tutmak için küçük tekneleriyle açılırlar. ";
const pages = {
  "/a": article,
  "/bare": "<!doctype html><html lang=en><title>Bare</title><body><h1>Hi</h1>",
  "/tr/haber": `<!doctype html><html lang=tr><meta charset=utf-8><title>Haber</title><link rel=alternate hreflang=en href=/en/news><body><p>${tr.repeat(6)}</p>`,
  "/en/news": "<!doctype html><html lang=en><title>News</title><body><p>English news</p>",
  "/only": `<!doctype html><html lang=tr><meta charset=utf-8><title>Sadece</title><body><p>${tr.repeat(6)}</p>`,
};
let voiceFile = "";
const server = createServer((q, r) => {
  if (q.url === "/voice" && voiceFile) return r.writeHead(200, { "access-control-allow-origin": "*" }).end(readFileSync(voiceFile));
  if (q.url === "/pic.svg") return r.writeHead(200, { "content-type": "image/svg+xml" }).end('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="300" height="200" fill="teal"/></svg>');
  const page = pages[q.url];
  r.writeHead(page ? 200 : 404, { "content-type": "text/html; charset=utf-8" }).end(page ?? "");
}).listen(0, "127.0.0.1");
await wait(100);
const site = `http://127.0.0.1:${server.address().port}`;

// The browser, spoken to over two pipes
const child = spawn(program, [...args, "--headless=new", "--remote-debugging-pipe", "--enable-unsafe-extension-debugging", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--mute-audio", "--window-size=1200,800", "--password-store=basic", "about:blank"], { stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"], detached: true });
let errors = "";
child.stderr.on("data", d => (errors += d));
let number = 0;
let rest = "";
const asked = new Map();
const logs = [];
child.stdio[4].setEncoding("utf8").on("data", d => {
  const parts = (rest + d).split("\0");
  rest = parts.pop();
  for (const p of parts) {
    const m = JSON.parse(p);
    if (m.id) (asked.get(m.id)?.(m), asked.delete(m.id));
    else if (m.method === "Runtime.exceptionThrown") logs.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  }
});
const send = (method, params = {}, sessionId) => new Promise((done, bad) => {
  const id = ++number;
  asked.set(id, m => (m.error ? bad(new Error(method + ": " + m.error.message)) : done(m.result)));
  child.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + "\0");
  setTimeout(() => asked.has(id) && (asked.delete(id), bad(new Error(method + " took too long"))), 45000);
});
const targets = async () => (await send("Target.getTargets")).targetInfos;
const until = async (what, ms = 8000) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(150)) {
    const got = await what();
    if (got) return got;
  }
  return null;
};
async function attach(targetId) {
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  await send("Runtime.enable", {}, sessionId);
  return {
    targetId, sessionId,
    async run(expression, userGesture = false) {
      const { result, exceptionDetails } = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture }, sessionId);
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      return result.value;
    },
    async picture(name) {
      const { data } = await send("Page.captureScreenshot", {}, sessionId);
      writeFileSync(join(work, name), Buffer.from(data, "base64"));
    },
    size: (width, height, scale = 1) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale, mobile: false }, sessionId),
    dark: on => send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: on ? "dark" : "light" }] }, sessionId),
  };
}

try {
  const { id } = await send("Extensions.loadUnpacked", { path: copy });
  step("loads with the right name", id === ID, id);
  const news = await until(async () => (await targets()).find(t => t.url.endsWith("whatsnew.html")));
  step("What's new opens by itself", news);
  const whats = await attach(news.targetId);
  await until(() => whats.run("document.querySelectorAll('.tag').length"));
  step("What's new has red NEW tags", await whats.run("[document.querySelectorAll('.tag').length, document.querySelectorAll('details[open]').length].join()") === "3,1");
  await whats.picture("new.png");
  const worker = await attach((await until(async () => (await targets()).find(t => t.type === "service_worker" && t.url.includes(ID)))).targetId);

  const openPage = async path => {
    const tab = await worker.run(`chrome.tabs.create({ url: ${JSON.stringify(path.includes(":") ? path : site + path)} }).then(t => t.id)`);
    const target = await until(async () => (await targets()).find(t => t.type === "page" && t.url.includes(path)));
    await wait(700);
    return Object.assign(await attach(target.targetId), { tab });
  };
  const helperPage = await openPage(`chrome-extension://${ID}/options.html`);
  const use = (name, page) => helperPage.run(`chrome.runtime.sendMessage({ use: "${name}", tabId: ${page.tab} })`);
  const front = page => worker.run(`chrome.tabs.update(${page.tab}, { active: true }).then(() => 1)`);
  await helperPage.picture("options.png");
  if (process.env.AMY) {
    voiceFile = process.env.AMY;
    await helperPage.run(`import("./voice/amy.js").then(async () => { const from = (await (await fetch("voice/amy.js")).text()).match(/https:\\/\\/huggingface[^"]*/)[0]; await (await caches.open("voice")).put(from, await fetch("${site}/voice")); location.reload(); })`).catch(() => {});
  } else {
    await helperPage.run("document.getElementById('get').click(), 1");
  }
  await wait(600);
  step("Amy is here", await until(() => helperPage.run("document.getElementById('helper').textContent.startsWith('Amy is ready')").catch(() => false), 90000), await helperPage.run("document.getElementById('helper').textContent"));

  // How fast it speaks
  const spoken = await helperPage.run(`(async () => {
    const maker = new Worker("voice/worker.js", { type: "module" }), out = [];
    for (const [id, text] of ["Hello.", "The sea is calm in the morning, and the fishermen leave the harbour before the sun is up.", "They come back at noon, with 3.5 tons of fish (mostly sardines)!"].entries()) {
      const from = performance.now();
      const { sound, error } = await new Promise(done => { maker.onmessage = e => done(e.data); maker.postMessage({ id, text }); });
      out.push(error ? { error } : { seconds: +((sound.size - 44) / 44100).toFixed(1), took: Math.round(performance.now() - from), wav: id && btoa(Array.from(new Uint8Array(await sound.arrayBuffer()), c => String.fromCharCode(c)).join("")) });
    }
    maker.terminate();
    return out;
  })()`);
  spoken.forEach((s, i) => s.wav && writeFileSync(join(work, `amy${i}.wav`), Buffer.from(s.wav, "base64")));
  step("Amy speaks, faster than she reads", spoken.every(s => s.seconds > 0.4) && spoken[1].took < spoken[1].seconds * 1000, spoken.map(({ wav, ...s }) => s));

  if (process.env.MEM) {
    // Memory of the whole browser: before, while Amy reads, and after she has closed
    const used = () => {
      let sum = 0;
      for (const pid of readdirSync("/proc").filter(p => /^\d+$/.test(p))) {
        try {
          if (readFileSync(`/proc/${pid}/cmdline`, "utf8").includes(profile) || readFileSync(`/proc/${pid}/cmdline`, "utf8").includes("--type=")) {
            if (readFileSync(`/proc/${pid}/stat`, "utf8").split(") ")[1].split(" ")[2] === String(child.pid)) sum += +readFileSync(`/proc/${pid}/smaps_rollup`, "utf8").match(/^Pss:\s+(\d+)/m)[1];
          }
        } catch { /* gone, or not ours */ }
      }
      return Math.round(sum / 1024);
    };
    const page = await openPage("/a");
    await wait(4000);
    const before = used();
    await use("read", page);
    await wait(9000);
    const during = used();
    await use("read", page);
    await wait(36000);
    console.log("MB before, while reading, after:", before, during, used());
    throw 0;
  }
  if (process.env.AI) {
    const news = await openPage("/a");
    const { windowId } = await worker.run(`chrome.tabs.get(${news.tab})`);
    await front(helperPage);
    await helperPage.run(`chrome.sidePanel.open({ windowId: ${windowId} }).then(() => 1)`, true);
    await front(news);
    const side = await until(async () => (await targets()).find(t => t.url.endsWith("/panel.html")));
    step("the real side panel opens", side, side?.type);
    let panel = await attach(side.targetId);
    await panel.size(400, 760);
    await send("Emulation.setFocusEmulationEnabled", { enabled: true }, panel.sessionId);
    await wait(1000);
    for (const site of process.env.AI.split(",")) {
      await worker.run(`chrome.storage.local.set({ aiSite: "${site}", aiLive: false }).then(() => 1)`);
      await wait(300);
      await panel.run("document.getElementById('ai-again').click(), 1");
      const host = await panel.run(`import("./sites.js").then(({ SITES }) => new URL(SITES.find(s => s[0] === "${site}")[2]).hostname)`);
      const target = await until(async () => (await targets()).find(t => t.type === "iframe" && t.url.includes(host.split(".")[0])), 12000);
      await wait(4000);
      const note = () => panel.run("document.getElementById('ai-note').textContent");
      let added = "";
      for (let i = 0; i < 3 && !added.startsWith("The page is added"); i++) {
        await panel.run("document.getElementById('ai-page').click(), 1");
        added = (await until(note, 5000)) ?? "";
        if (!added.startsWith("The page is added")) await wait(1500);
      }
      step(`${site}: is shown`, target, target?.url);
      step(`${site}: takes the page`, added.startsWith("The page is added"), added);
      if (target && added.startsWith("The page is added")) {
        // The frame may have been loaded again since.
        const inside = await attach((await targets()).find(t => t.type === "iframe" && t.url.includes(host.split(".")[0])).targetId);
        const text = () => inside.run("(e => e.value ?? e.innerText)(document.activeElement)");
        await inside.run("document.execCommand('insertText', false, 'MY QUESTION'), 1");
        await panel.run("document.getElementById('ai-page').click(), 1");
        await wait(1200);
        const now = await text();
        step(`${site}: once, and my question stays`, now.split("[End of the page]").length === 2 && now.includes("MY QUESTION") && now.includes("Part 30."), now.slice(-60));
      }
      await panel.picture(`ai-${site}.png`);
    }
    // The small window of the tools while the AI is open
    const frameId = async () => (await targets()).find(t => t.type === "iframe" && t.url.startsWith("https://"))?.targetId;
    const old = await frameId();
    await front(news);
    const openTools = async () => {
      await worker.run(`chrome.action.openPopup({ windowId: ${windowId} }).then(() => 1)`, true);
      return attach((await until(async () => (await targets()).find(t => t.url.endsWith("/tools.html")))).targetId);
    };
    const popup = await openTools();
    await wait(500);
    step("the button opens the small window", (await worker.run("chrome.action.getPopup({})")).endsWith("tools.html") && !(await worker.run("chrome.sidePanel.getPanelBehavior()")).openPanelOnActionClick, await popup.run("[innerWidth, document.documentElement.scrollHeight]"));
    await popup.picture("popup.png");
    popup.run("document.querySelector('[data-tool=read]').click(), 1", true).catch(() => {});
    step("read aloud from it", await until(() => news.run("!!CSS.highlights.get('reefora-speak')")));
    step("then it closes", await until(async () => !(await targets()).some(t => t.url.endsWith("/tools.html"))));
    step("Ask AI stays open, with its conversation", old && old === (await frameId()));
    await use("read", news);
    // Ask AI from the small window, with the panel closed
    await panel.run("close()").catch(() => {});
    const gone = await until(async () => !(await targets()).some(t => t.url.endsWith("/panel.html")));
    const again = await openTools();
    await wait(400);
    again.run("document.querySelector('[data-tool=ai]').click(), 1", true).catch(() => {});
    const second = await until(async () => (await targets()).find(t => t.url.endsWith("/panel.html")));
    step("Ask AI opens from the small window", gone && second);
    panel = await attach(second.targetId);
    await panel.size(400, 760);
    await send("Emulation.setFocusEmulationEnabled", { enabled: true }, panel.sessionId);
    await wait(1000);
    // Live
    const bare = await openPage("/only");
    await worker.run("chrome.storage.local.set({ aiSite: 'gemini', aiLive: true }).then(() => 1)");
    await wait(300);
    await panel.run("document.getElementById('ai-again').click(), 1");
    const target = await until(async () => (await targets()).find(t => t.type === "iframe" && t.url.includes("gemini.google.com")), 12000);
    await wait(5000);
    const inside = await attach(target.targetId);
    const has = () => inside.run("(e => !!e && (e.value ?? e.innerText).includes('Deniz'))(document.querySelector('.ql-editor'))");
    step("Live: nothing before I go to the AI", !(await has()));
    await panel.run("document.querySelector('#ai iframe').focus(), 1");
    await wait(1500);
    step("Live: nor when only the keyboard goes there", !(await has()));
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: 200, y: 330, button: "left", clickCount: 1 }, panel.sessionId);
    step("Live: the page comes when I click there", await until(has, 6000));
    await worker.run("chrome.storage.local.set({ aiNot: ['127.0.0.1'] }).then(() => 1)");
    step("Live: can be off for a website", await until(() => panel.run("document.getElementById('ai-not').textContent.startsWith('Live is off on')")));
    // A normal tab keeps its protection
    const rules = await worker.run("chrome.declarativeNetRequest.getSessionRules()");
    step("the exception is only for the panel", rules.length === 1 && rules[0].condition.tabIds.join() === "-1");
    step("no errors in the pages", !logs.filter(l => l.includes(ID)).length, logs.filter(l => l.includes(ID)));
    throw 0;
  }

  // Pictures
  const a = await openPage("/a");
  step("snapshot", (await use("shot", a)).ok);
  const whole = await use("whole", a);
  step("scroll shot", whole.ok, whole);
  await wait(800);
  const files = readdirSync(downloads);
  step("both are saved", files.length === 2 && files.every(f => f.startsWith("Life by the sea")), files);
  step("the page is as before", await a.run("scrollY === 0 && !document.querySelector('#reefora-shot, [data-reefora-shot]') && document.querySelector('header').style.visibility === ''"));

  // Read aloud
  step("read aloud starts", (await use("read", a)).ok);
  const said = await until(() => a.run("CSS.highlights.get('reefora-speak') && [...CSS.highlights.get('reefora-speak')].map(r => r.toString())[0]"));
  step("marks the first sentence", said && !said.includes("Menu"), said);
  const next = await until(() => a.run(`(t => t !== ${JSON.stringify(said)} && t)([...(CSS.highlights.get('reefora-speak') ?? [])].map(r => r.toString())[0])`), 20000);
  step("goes on to the next one", next, next);
  await a.picture("speak.png");
  await front(a);
  // The bar is closed to pages, so this looks for the button by its place.
  const chosen = () => worker.run("chrome.storage.local.get({ voice: 'amy' }).then(s => s.voice)");
  const { w, h } = await a.run("({ w: innerWidth, h: innerHeight })");
  for (let x = w / 2 + 30; x < w / 2 + 110 && (await chosen()) === "amy"; x += 12) {
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y: h - 45, button: "left", clickCount: 1 }, a.sessionId);
    await wait(150);
  }
  step("the bar changes the voice", (await chosen()) === "browser" && (await a.run("!!CSS.highlights.get('reefora-speak')")));
  await wait(1500);
  await a.picture("voice.png");
  await use("read", a);
  step("the second press stops it", await a.run("!CSS.highlights.get('reefora-speak')"));

  // Reading view
  step("reading view", (await use("view", a)).ok);
  const reader = await until(() => a.run("location.pathname === '/reader.html' && document.querySelectorAll('#reefora-article p').length > 20"));
  step("shows the article", reader);
  step("without menu and scripts", await a.run("!document.body.innerText.includes('Menu words') && !document.querySelector('[onclick], #reefora-article script') && document.querySelectorAll('#reefora-article img').length === 1"));
  await a.picture("reader.png");
  await front(a);
  step("reads in the reading view", (await use("read", a)).ok && (await until(() => a.run("!!CSS.highlights.get('reefora-speak')"))));
  await use("read", a);
  step("and back", (await use("view", a)).ok && (await until(() => a.run("location.pathname === '/a'"))));
  const bare = await openPage("/bare");
  const none = await use("view", bare);
  step("says when there is no article", !none.ok, none.text);
  step("not on the browser's own pages", !(await use("view", helperPage)).ok);

  // English
  const t = await openPage("/tr/haber");
  step("opens the English version", await until(() => t.run("location.pathname === '/en/news'")));
  const only = await openPage("/only");
  await wait(3500);
  await only.picture("offer.png");
  step("translate", (await use("translate", only)).ok);
  step("the page is in English", await until(() => only.run("/fish/i.test(document.body.innerText) && !/Deniz/.test(document.body.innerText)"), 15000), await only.run("document.body.innerText.slice(0, 90)"));

  // The panel
  const panel = await openPage(`chrome-extension://${ID}/tools.html`);
  await panel.size(312, 420, 2);
  await panel.run("document.querySelector('[data-tool=text]').click(), 1");
  await panel.run("document.querySelector('#text textarea').value = 'Guten Morgen'; document.querySelector('#text').requestSubmit(); 1");
  step("translates a text", /good morning/i.test(await until(() => panel.run("(t => t.length > 2 && t)(document.querySelector('output').textContent)"), 10000)));
  await panel.picture("panel-text.png");
  await panel.run("document.querySelector('[data-tool=text]').click(), 1");
  await panel.picture("panel.png");
  await panel.dark(true);
  await panel.picture("panel-dark.png");
  await panel.run("document.querySelector('#english').click(), 1");
  step("the switch is kept", await until(() => worker.run("chrome.storage.local.get('englishOn').then(s => s.englishOn === false)")));
  const off = await openPage("/tr/haber");
  await wait(2500);
  step("off means off", await off.run("location.pathname === '/tr/haber'"));

  // A file from this computer
  const filePage = await openPage(`chrome-extension://${ID}/file.html`);
  await filePage.picture("file.png");
  step("opens a PDF file", await filePage.run(`(() => { const pdf = new File(["%PDF-1.1\\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj trailer<</Root 1 0 R>>"], "x.pdf", { type: "application/pdf" }); const list = new DataTransfer(); list.items.add(pdf); const p = document.querySelector("input"); p.files = list.files; p.dispatchEvent(new Event("change")); return true; })()`) && (await until(() => filePage.run("document.title === 'x.pdf' && document.querySelector('iframe')?.src.startsWith('blob:')"))));
  await wait(1200);
  await filePage.picture("pdf.png");

  // QR codes of all sizes, read by another program
  const codes = await panel.run(`import("./qr.js").then(({ qr }) => [9, 40, 90, 150, 300, 600, 1200].map(n => { const t = "https://example.com/" + "aB3-_".repeat(500).slice(0, n); return [t, qr(t).map(r => r.map(Number).join("")).join("\\n")]; }))`);
  writeFileSync(join(work, "codes.json"), JSON.stringify(codes));
  const read = execFileSync("python3", ["-I", "-c", `
import json,sys,cv2,numpy as np
for t,c in json.load(open(sys.argv[1])):
    m=np.array([[255-255*int(x) for x in r] for r in c.split()],np.uint8); m=np.pad(m,4,constant_values=255); m=np.kron(m,np.ones((6,6),np.uint8))
    print(int(cv2.QRCodeDetector().detectAndDecode(m)[0]==t),end=" ")`, join(work, "codes.json")]).toString().trim();
  step("QR codes can be read", !read.includes("0"), read);

  step("no errors in the pages", !logs.length, logs);
} catch (e) {
  if (e !== 0) {
  step("ran to the end", false, String(e.stack));
  if (!number || !existsSync(join(work, "new.png"))) console.log(errors.slice(-1500));
  }
} finally {
  await send("Browser.close").catch(() => {});
  await wait(500);
  try { process.kill(-child.pid); } catch { /* gone */ }
  server.close();
  console.log(failed ? `${failed} failed` : "all passed");
  process.exit(failed ? 1 : 0);
}
