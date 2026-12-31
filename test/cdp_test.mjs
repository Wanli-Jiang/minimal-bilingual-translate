// End-to-end test of the minimal extension in headless Chromium, fully offline.
// usage: node cdp_test.mjs <chrome> <extDir> <outJson>   (normally started by run.sh)
// Needs mock_openai.py on 127.0.0.1:18080 and site/ served on 127.0.0.1:18081.
// Screenshots are written next to <outJson>.
import { spawn } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const [chrome, extSource, outJson] = process.argv.slice(2);
const mockPort = process.env.MOCK_PORT || "18080";
const sitePort = process.env.SITE_PORT || "18081";
const docsPort = process.env.DOCS_PORT || "18443";
const work = mkdtempSync(join(tmpdir(), "mt-test-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Test-only copy: pre-grant 127.0.0.1 so no permission prompt is needed (the real build asks per API origin).
const extDir = join(work, "ext");
cpSync(extSource, extDir, { recursive: true });
const manifest = JSON.parse(readFileSync(join(extDir, "manifest.json"), "utf8"));
manifest.host_permissions = ["http://127.0.0.1/*"];
writeFileSync(join(extDir, "manifest.json"), JSON.stringify(manifest));

const proc = spawn(chrome, [
  "--headless=new", "--no-sandbox", "--no-first-run", "--no-default-browser-check", "--disable-gpu",
  `--user-data-dir=${join(work, "profile")}`, "--remote-debugging-port=0", "--window-size=1280,800",
  `--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`,
  "--enable-unsafe-extension-debugging", // allows Extensions.triggerAction (a real icon click)
  "--ignore-certificate-errors", // the Google Docs stand-in uses a throwaway certificate
  "--proxy-server=direct://", // ignore HTTPS_PROXY so the resolver rules below really cut the network
  // docs.google.com and other.test are served by the local test servers; every other host fails to resolve.
  `--host-resolver-rules=MAP docs.google.com 127.0.0.1:${docsPort}, MAP other.test 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost`,
  "about:blank",
], { stdio: ["ignore", "ignore", "pipe"] });

const wsUrl = await new Promise((resolve, reject) => {
  let buf = "";
  proc.stderr.on("data", (d) => {
    buf += d;
    const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
    if (m) resolve(m[1]);
  });
  setTimeout(() => reject(new Error("chrome did not start")), 20000);
});

const ws = new WebSocket(wsUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let nextId = 1;
const pending = new Map();
const sessions = new Map(); // sessionId -> {type, url}
const requests = [];
const send = (method, params = {}, sessionId) =>
  new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });

ws.addEventListener("message", ({ data }) => {
  const msg = JSON.parse(data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
    return;
  }
  const { method, params, sessionId } = msg;
  if (method === "Target.attachedToTarget") {
    sessions.set(params.sessionId, { type: params.targetInfo.type, url: params.targetInfo.url, targetId: params.targetInfo.targetId });
    send("Network.enable", {}, params.sessionId).catch(() => {});
    send("Runtime.runIfWaitingForDebugger", {}, params.sessionId).catch(() => {});
  } else if (method === "Network.requestWillBeSent") {
    requests.push({ url: params.request.url, target: sessions.get(sessionId)?.type });
  }
});

await send("Target.setDiscoverTargets", { discover: true });
await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
const attachAll = async () => {
  const { targetInfos } = await send("Target.getTargets");
  for (const t of targetInfos) {
    if (t.attached || !["service_worker", "page"].includes(t.type)) continue;
    try { await send("Target.attachToTarget", { targetId: t.targetId, flatten: true }); } catch {}
  }
  return targetInfos;
};
const sessionFor = async (predicate) => {
  for (let i = 0; i < 40; i++) {
    const infos = await attachAll();
    for (const [sid, s] of sessions) {
      const info = infos.find((t) => t.url === s.url) ?? s;
      if (predicate({ ...s, url: info.url })) return sid;
    }
    await sleep(250);
  }
  throw new Error("target not found");
};
const evalIn = async (sid, expression, userGesture = false) => {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture }, sid);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result?.value;
};

const shotDir = dirname(outJson);
const shoot = async (sid, name) => {
  const { data } = await send("Page.captureScreenshot", { format: "png" }, sid);
  writeFileSync(join(shotDir, name), Buffer.from(data, "base64"));
};

const checks = [];
const check = (name, ok, detail) => {
  checks.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail === undefined ? "" : `  ${JSON.stringify(detail)}`}`);
};

const pageState = `(() => {
  const tr = (id) => document.getElementById(id)?.querySelector('.mt-tr')?.textContent ?? null;
  const all = [...document.querySelectorAll('.mt-tr')];
  return {
    translated: all.length,
    visible: all.filter((n) => n.offsetParent !== null).length,
    off: document.documentElement.classList.contains('mt-off'),
    h1: document.querySelector('h1 .mt-tr')?.textContent ?? null,
    mixed: tr('mixed'), li1: tr('li1'), dynamic: tr('dynamic'), last: tr('last'),
    code: document.querySelector('#code .mt-tr') !== null, zh: tr('zh'), skip: tr('skip'), edit: tr('edit'),
    toast: document.getElementById('mt-toast')?.textContent ?? null,
  };
})()`;

const result = { checks };
try {
  // Chromium ships component extensions with their own background.js; pick ours by manifest name.
  let sw;
  for (let i = 0; i < 40 && !sw; i++) {
    await attachAll();
    for (const [sid, s] of sessions) {
      if (s.type !== "service_worker") continue;
      const name = await evalIn(sid, "chrome.runtime.getManifest().name").catch(() => null);
      if (name === manifest.name) sw = sid;
    }
    if (!sw) await sleep(250);
  }
  if (!sw) throw new Error("extension service worker not found");
  const extId = new URL(sessions.get(sw).url).host;
  for (let i = 0; i < 40 && !(await evalIn(sw, "typeof chrome.storage?.local === 'object' && typeof translateTab === 'function'")); i++) await sleep(250);
  const setConfig = (apiUrl) =>
    evalIn(sw, `chrome.storage.local.set(${JSON.stringify({ apiUrl, model: "mock", apiKey: "test-key" })}).then(() => true)`);
  const badgeOf = (url) =>
    evalIn(sw, `chrome.tabs.query({}).then((tabs) => tabs.find((t) => t.url === ${JSON.stringify(url)})).then(async (tab) => ({
      text: await chrome.action.getBadgeText({ tabId: tab.id }),
      title: await chrome.action.getTitle({ tabId: tab.id }),
    }))`);
  const pillState = `(() => {
    const host = document.getElementById('mt-status');
    const btn = host?.shadowRoot?.querySelector('button');
    if (!btn) return null;
    return {
      inBody: document.body.contains(host),
      hidden: btn.hidden,
      state: btn.dataset.state ?? null,
      label: btn.querySelector('.label')?.textContent ?? null,
    };
  })()`;
  const openAndTranslate = async (query) => {
    const url = `http://127.0.0.1:${sitePort}/index.html?${query}`;
    await send("Target.createTarget", { url });
    const page = await sessionFor((s) => s.type === "page" && s.url === url);
    await sleep(2000); // let the page's own script add #dynamic
    const click = () => evalIn(sw, `chrome.tabs.query({url: ${JSON.stringify(url)}}).then(([tab]) => translateTab(tab)).then(() => true)`);
    await click();
    return { url, page, click };
  };

  // 1. Normal mode: bilingual output, lazy loading, skips, toggling, badge & status pill.
  await setConfig(`http://127.0.0.1:${mockPort}/v1`);
  const normal = await openAndTranslate("normal");
  await sleep(3000);
  const first = await evalIn(normal.page, pageState);
  await shoot(normal.page, "screenshot-page.png");
  check("heading and mixed inline paragraph translated", first.h1 && first.mixed?.startsWith("【译】Lighthouses use a Fresnel lens"), { h1: first.h1, mixed: first.mixed });
  check("list item translated inline", first.li1 === "【译】Automated lights");
  check("content added later by the page is translated", first.dynamic?.startsWith("【译】This paragraph"));
  check("code, Chinese, .notranslate and contenteditable skipped", !first.code && !first.zh && !first.skip && !first.edit);
  // 800px viewport + 600px preload margin covers roughly half of the 67 text blocks.
  check("only paragraphs near the viewport translated first", first.translated < 50 && first.last === null, { translated: first.translated });
  const badgeOnZh = await badgeOf(normal.url);
  const pillOnZh = await evalIn(normal.page, pillState);
  check("toolbar badge and status pill show active Chinese translation state",
    badgeOnZh.text === "译" && badgeOnZh.title.includes("简体中文") &&
      pillOnZh && !pillOnZh.inBody && !pillOnZh.hidden && pillOnZh.state === "on" && pillOnZh.label === "双语 · 译为中文",
    { badge: badgeOnZh, pill: pillOnZh });
  await evalIn(normal.page, "window.scrollTo(0, document.body.scrollHeight)");
  await sleep(2500);
  const scrolled = await evalIn(normal.page, pageState);
  check("scrolling translates the rest", scrolled.last?.startsWith("【译】The final") && scrolled.translated > first.translated, { before: first.translated, after: scrolled.translated });
  await normal.click();
  await sleep(300);
  const off = await evalIn(normal.page, pageState);
  const badgeOff = await badgeOf(normal.url);
  const pillOffImmediate = await evalIn(normal.page, pillState);
  check("second click hides translations and updates badge/status to original",
    off.off && off.visible === 0 && badgeOff.text === "" && pillOffImmediate?.label === "已切回原文",
    { badge: badgeOff, pill: pillOffImmediate });
  await sleep(2000);
  const pillOffLater = await evalIn(normal.page, pillState);
  check("original-mode status pill auto-hides to keep page clean", pillOffLater?.hidden === true, pillOffLater);
  await normal.click();
  await sleep(300);
  const on = await evalIn(normal.page, pageState);
  const badgeBackOn = await badgeOf(normal.url);
  check("third click shows translations again and restores badge",
    !on.off && on.visible > 0 && badgeBackOn.text === "译", badgeBackOn);

  // 1b. Selection translation. The Alt+S path reads the page selection; the context-menu path passes the text.
  const selUrl = `http://127.0.0.1:${sitePort}/index.html?selection`;
  await send("Target.createTarget", { url: selUrl });
  const selPage = await sessionFor((s) => s.type === "page" && s.url === selUrl);
  await sleep(500);
  // The shortcut passes only the tab; the context menu also passes the selected text and its frame.
  const translateSel = (text) =>
    evalIn(sw, `chrome.tabs.query({url: ${JSON.stringify(selUrl)}}).then(([tab]) => translateSelection(tab${text ? `, ${JSON.stringify(text)}, 0` : ""})).then(() => true)`);
  const bubble = `(() => {
    const host = document.getElementById('mt-selection');
    if (!host) return null;
    const r = host.shadowRoot.querySelector('.box').getBoundingClientRect();
    return { text: host.shadowRoot.querySelector('.text').textContent, copy: !host.shadowRoot.querySelector('.copy').hidden,
      inView: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, inBody: document.body.contains(host),
      pageTranslations: document.querySelectorAll('.mt-tr').length };
  })()`;
  await evalIn(selPage, "{ const r = document.createRange(); r.selectNodeContents(document.getElementById('mixed')); getSelection().removeAllRanges(); getSelection().addRange(r); true }");
  await translateSel("");
  const selEn = await evalIn(selPage, bubble);
  check("Alt+S: selected English shown in a Chinese bubble next to it", selEn?.text.startsWith("【译】Lighthouses use a Fresnel lens") && selEn.copy && selEn.inView, selEn);
  check("selection bubble lives outside the page body and does not trigger page translation", selEn && !selEn.inBody && selEn.pageTranslations === 0);
  await evalIn(selPage, "document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape'})); true");
  check("Escape closes the bubble", (await evalIn(selPage, bubble)) === null);
  await translateSel("这一段已经是中文了，不应该再被翻译。");
  const selZh = await evalIn(selPage, bubble);
  check("context menu: selected Chinese is translated into English", selZh?.text === "[EN]这一段已经是中文了，不应该再被翻译。", selZh?.text);
  await shoot(selPage, "screenshot-selection.png");
  await evalIn(selPage, "getSelection().removeAllRanges(); true");
  await translateSel("");
  const menu = await evalIn(sw, "chrome.contextMenus.update('translate-selection', {}).then(() => 'registered', (e) => String(e))");
  check("context menu item is registered", menu === "registered", menu);
  check("Alt+S without a selection shows a hint", (await evalIn(selPage, bubble))?.text === "请先选中要翻译的文字");

  // 1c. Real icon clicks: only activeTab grants access, because localhost, other.test and docs.google.com
  // are not in the test copy's host permissions.
  // triggerAction wants the "tab" target that holds the page target.
  const clickIcon = async (url) => {
    const { targetInfos } = await send("Target.getTargets", { filter: [{ type: "tab" }] });
    const tab = targetInfos.find((t) => t.url === url);
    if (!tab) throw new Error(`no tab target for ${url}`);
    await send("Extensions.triggerAction", { id: extId, targetId: tab.targetId });
  };
  const openTab = async (url) => {
    const { targetId } = await send("Target.createTarget", { url });
    return { url, page: await sessionFor((s) => s.targetId === targetId) };
  };
  const tabFor = (url) => `chrome.tabs.query({}).then((tabs) => tabs.find((t) => t.url === ${JSON.stringify(url)}))`;
  const framesUrl = `http://localhost:${sitePort}/frames.html`;
  const frames = await openTab(framesUrl);
  await sleep(1500);
  await clickIcon(frames.url);
  await sleep(3000);
  const frameState = (session) => evalIn(session, `(() => {
    const toast = document.getElementById('mt-toast');
    return { top: document.querySelector('#top .mt-tr')?.textContent ?? null, reports: frameReports, toast: toast?.textContent ?? null,
      info: toast?.classList.contains('mt-info') ?? false, link: toast?.querySelector('a')?.href ?? null };
  })()`);
  const framesState = await frameState(frames.page);
  check("icon click (activeTab only) translates the page", framesState.top?.startsWith("【译】This page embeds"), framesState.top);
  check("same-origin iframe is translated", framesState.reports.same?.startsWith("【译】Text inside a frame"), framesState.reports);
  check("cross-origin iframe is skipped and the user gets a link to open it",
    !("cross" in framesState.reports) && framesState.info && framesState.toast?.includes("other.test") &&
      framesState.link === `http://other.test:${sitePort}/frame.html`, framesState);
  // A sandboxed frame has an opaque origin, which activeTab does not cover even when its URL is same-origin.
  const sandboxed = await openTab(`http://localhost:${sitePort}/sandboxed.html`);
  await sleep(1500);
  await clickIcon(sandboxed.url);
  await sleep(3000);
  const sandboxedState = await frameState(sandboxed.page);
  check("sandboxed iframe is skipped and the user gets a link to open it",
    sandboxedState.top && !("sandboxed" in sandboxedState.reports) && sandboxedState.link === `http://localhost:${sitePort}/frame.html`, sandboxedState);
  // Opened on its own, the frame's page is translated even if the server sandboxes it with a CSP header.
  const alone = await openTab(`http://localhost:${sitePort}/frame.html?csp=sandbox`);
  await sleep(1000);
  await clickIcon(alone.url);
  await sleep(2500);
  const aloneState = await evalIn(alone.page, "({ origin: self.origin, fp: document.querySelector('#fp .mt-tr')?.textContent ?? null })");
  check("a page served with a CSP sandbox header (opaque origin) is translated", aloneState.origin === "null" && aloneState.fp?.startsWith("【译】Text inside"), aloneState);
  await evalIn(frames.page, `{ const f = document.getElementById('same'), d = f.contentDocument, r = d.createRange();
    r.selectNodeContents(d.getElementById('fp').firstChild); d.getSelection().removeAllRanges(); d.getSelection().addRange(r); f.contentWindow.focus(); true }`);
  await evalIn(sw, `${tabFor(framesUrl)}.then((tab) => translateSelection(tab)).then(() => true)`);
  await sleep(1500);
  const frameBubble = await evalIn(frames.page,
    "document.getElementById('same').contentDocument.getElementById('mt-selection')?.shadowRoot.querySelector('.text').textContent ?? null");
  check("Alt+S finds a selection inside an iframe", frameBubble === "【译】Text inside a frame should be translated", frameBubble);

  // 1d. Google Docs Option A: stays on the editor page, opens in-page bilingual sidebar via /export?format=html,
  //     preserves inline monospace code, skips code blocks, sanitizes HTML, supports outline/toggle/refresh/Alt+S,
  //     and falls back to /mobilebasic when export returns 403.
  const docId = "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcd";
  const docsUrl = `https://docs.google.com/document/d/${docId}/edit?tab=t.0`;
  const docs = await openTab(docsUrl);
  await sleep(1200);
  await clickIcon(docs.url);
  await sleep(3000);
  const docsState = await evalIn(docs.page, `(() => {
    const host = document.getElementById('mt-gdocs-drawer');
    const sr = host?.shadowRoot;
    if (!sr) return null;
    const tr = (id) => sr.querySelector('#' + id + ' .mt-tr')?.textContent ?? null;
    return {
      url: location.href,
      inBody: document.body.contains(host),
      source: sr.querySelector('.badge')?.textContent ?? null,
      status: sr.querySelector('.status-text')?.textContent ?? null,
      p1: tr('p1'),
      pInline: tr('p-inline'),
      pInlineSpans: [...sr.querySelectorAll('#p-inline .mt-tr .mt-tr-code')].map((n) => n.textContent),
      pCodeSkipped: sr.querySelector('#p-code .mt-tr') === null,
      xssBlocked: window.__xss !== true && sr.querySelector('#bad-link')?.getAttribute('href') === null,
      outlineCount: sr.querySelectorAll('.outline-bar button').length,
      drawerVisible: !sr.querySelector('.drawer').hidden,
    };
  })()`);
  const docsBadge = await badgeOf(docsUrl);
  check("Google Docs: stays on editor, opens HTML export sidebar, preserves code, sanitizes XSS, builds outline",
    docsState && docsState.url === docsUrl && !docsState.inBody && docsState.drawerVisible &&
      docsState.source === "HTML 导出" && docsState.status === "双语 · 译为中文" &&
      docsState.p1?.startsWith("【译】The museum will open") &&
      docsState.pInline === "【译】Run gdocs_sync --dry-run before publishing." &&
      JSON.stringify(docsState.pInlineSpans) === JSON.stringify(["gdocs_sync --dry-run"]) &&
      docsState.pCodeSkipped && docsState.xssBlocked && docsState.outlineCount === 2 &&
      docsBadge.text === "译",
    { docsState, docsBadge });

  // Inside drawer: toggle Original/Bilingual button hides & restores translations; icon click collapses/reopens drawer.
  await evalIn(docs.page, "document.getElementById('mt-gdocs-drawer').shadowRoot.querySelector('.toggle-tr-btn').click(); true");
  await sleep(300);
  const docsOrig = await evalIn(docs.page, "({ hiddenTr: getComputedStyle(document.getElementById('mt-gdocs-drawer').shadowRoot.querySelector('#p1 .mt-tr')).display === 'none', label: document.getElementById('mt-gdocs-drawer').shadowRoot.querySelector('.toggle-tr-btn').textContent })");
  await evalIn(docs.page, "document.getElementById('mt-gdocs-drawer').shadowRoot.querySelector('.toggle-tr-btn').click(); true");
  await sleep(300);
  await clickIcon(docs.url);
  await sleep(300);
  const docsClosed = await evalIn(docs.page, "document.getElementById('mt-gdocs-drawer').shadowRoot.querySelector('.drawer').hidden");
  const docsBadgeClosed = await badgeOf(docsUrl);
  await clickIcon(docs.url);
  await sleep(300);
  const docsReopened = await evalIn(docs.page, "!document.getElementById('mt-gdocs-drawer').shadowRoot.querySelector('.drawer').hidden");
  const docsBadgeReopened = await badgeOf(docsUrl);
  check("Google Docs sidebar supports original/bilingual toggle and icon collapse/reopen with badge sync",
    docsOrig.hiddenTr && docsOrig.label === "原文" && docsClosed && docsBadgeClosed.text === "" &&
      docsReopened && docsBadgeReopened.text === "译",
    { docsOrig, docsClosed, docsBadgeClosed, docsReopened, docsBadgeReopened });

  // Refresh button fetches updated draft (V2) and re-translates.
  await evalIn(docs.page, "document.getElementById('mt-gdocs-drawer').shadowRoot.querySelector('.refresh-btn').click(); true");
  await sleep(2500);
  const docsRefreshed = await evalIn(docs.page, "document.getElementById('mt-gdocs-drawer').shadowRoot.querySelector('#p1 .mt-tr')?.textContent ?? null");
  check("Google Docs sidebar refresh fetches latest edits and re-translates",
    docsRefreshed?.startsWith("【译】Updated draft: the gallery opens"), docsRefreshed);

  // Alt+S selection translation works inside the Google Docs sidebar Shadow DOM.
  await evalIn(docs.page, `{ const sr = document.getElementById('mt-gdocs-drawer').shadowRoot; const r = document.createRange();
    r.selectNodeContents(sr.getElementById('p2').firstChild); const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r); true }`);
  await evalIn(sw, `${tabFor(docsUrl)}.then((tab) => translateSelection(tab)).then(() => true)`);
  await sleep(1500);
  const docsSel = await evalIn(docs.page, "document.getElementById('mt-selection')?.shadowRoot.querySelector('.text').textContent ?? null");
  check("Alt+S selection translation works inside Google Docs sidebar",
    docsSel?.startsWith("【译】Curators will catalogue historic"), docsSel);

  // Export 403 fallback -> automatically switches to /mobilebasic inside the same sidebar.
  const noExportId = "NOEXPORT0123456789abcdefghij";
  const docsFallbackUrl = `https://docs.google.com/document/d/${noExportId}/edit`;
  const docsFb = await openTab(docsFallbackUrl);
  await sleep(1000);
  await clickIcon(docsFb.url);
  await sleep(3000);
  const fbState = await evalIn(docsFb.page, `(() => {
    const sr = document.getElementById('mt-gdocs-drawer')?.shadowRoot;
    return {
      url: location.href,
      source: sr?.querySelector('.badge')?.textContent ?? null,
      p1: sr?.querySelector('#p1 .mt-tr')?.textContent ?? null,
    };
  })()`);
  check("Google Docs sidebar falls back to /mobilebasic when /export?format=html returns 403",
    fbState.url === docsFallbackUrl && fbState.source === "MobileBasic" &&
      fbState.p1?.startsWith("【译】Fallback mobilebasic text"), fbState);

  const rewritten = await evalIn(sw, `[
    "https://docs.google.com/document/u/1/d/${docId}/edit?tab=t.1#heading=h.1", "https://docs.google.com/document/d/${docId}/mobilebasic",
    "https://docs.google.com/document/d/e/2PACX-1vQ/pub", "https://docs.google.com/spreadsheets/d/${docId}/edit",
    "https://example.com/document/d/${docId}/edit"].map(googleDocsUrls)`);
  check("Docs URL builder keeps account index and tab param, leaves other pages alone",
    JSON.stringify(rewritten) === JSON.stringify([
      {
        exportUrl: `https://docs.google.com/document/u/1/d/${docId}/export?format=html&tab=t.1`,
        basicUrl: `https://docs.google.com/document/u/1/d/${docId}/mobilebasic?tab=t.1`,
      },
      null, null, null, null,
    ]), rewritten);

  // 1e. A page whose text is only drawn on a canvas says so instead of doing nothing.
  const canvas = await openTab(`http://127.0.0.1:${sitePort}/canvas.html`);
  await sleep(1000);
  await clickIcon(canvas.url);
  await sleep(2500);
  const canvasToast = await evalIn(canvas.page, "document.getElementById('mt-toast')?.textContent ?? null");
  const canvasBadge = await badgeOf(canvas.url);
  const canvasPill = await evalIn(canvas.page, pillState);
  check("page without any text explains why nothing is translated and keeps badge/pill clear",
    canvasToast?.startsWith("这个页面上没有找到可翻译的文字") && canvasBadge.text === "" && (!canvasPill || canvasPill.hidden),
    { canvasToast, canvasBadge, canvasPill });

  // 1e2. Chinese webpage auto-translates inline into English, skips English & code, shows EN badge & clickable status pill.
  const zhUrl = `http://127.0.0.1:${sitePort}/chinese.html`;
  const zhTab = await openTab(zhUrl);
  await sleep(1000);
  await clickIcon(zhTab.url);
  await sleep(2500);
  const zhState = await evalIn(zhTab.page, `(() => {
    const trEl = (id) => document.getElementById(id)?.querySelector('.mt-tr');
    return {
      h1: trEl('zh-h1')?.textContent ?? null,
      h1Lang: trEl('zh-h1')?.lang ?? null,
      h1Inline: trEl('zh-h1')?.classList.contains('mt-inline') ?? false,
      long: trEl('zh-long')?.textContent ?? null,
      longInline: trEl('zh-long')?.classList.contains('mt-inline') ?? false,
      inlineCode: trEl('zh-inline-code')?.textContent ?? null,
      inlineCodeSpans: [...(document.querySelectorAll('#zh-inline-code .mt-tr .mt-tr-code'))].map((n) => n.textContent),
      mixedTech: trEl('zh-mixed-tech')?.textContent ?? null,
      enQuoteSkipped: trEl('en-quote') === null,
      preSkipped: trEl('zh-pre') === null,
    };
  })()`);
  const zhBadge = await badgeOf(zhUrl);
  const zhPill = await evalIn(zhTab.page, pillState);
  check("Chinese page auto-translates inline into English with code preserved and English/code skipped",
    zhState.h1 === "[EN]大模型推理优化笔记" && zhState.h1Lang === "en" && zhState.h1Inline &&
      zhState.long?.startsWith("[EN]在现代 GPU 上部署") && !zhState.longInline &&
      zhState.inlineCode === "[EN]运行 npm install 安装依赖后即可启动。" &&
      JSON.stringify(zhState.inlineCodeSpans) === JSON.stringify(["npm install"]) &&
      zhState.mixedTech?.startsWith("[EN]使用 TensorRT-LLM") &&
      zhState.enQuoteSkipped && zhState.preSkipped,
    zhState);
  check("Chinese page shows EN badge and status pill; clicking pill toggles back to original",
    zhBadge.text === "EN" && zhBadge.title.includes("英文") &&
      zhPill?.state === "on" && zhPill?.label === "双语 · 译为英文",
    { badge: zhBadge, pill: zhPill });
  await evalIn(zhTab.page, "document.getElementById('mt-status').shadowRoot.querySelector('button').click(); true");
  await sleep(500);
  const zhAfterPillClick = await evalIn(zhTab.page, "document.documentElement.classList.contains('mt-off')");
  const zhBadgeAfterPill = await badgeOf(zhUrl);
  check("clicking status pill toggles off translations and clears badge",
    zhAfterPillClick === true && zhBadgeAfterPill.text === "",
    { off: zhAfterPillClick, badge: zhBadgeAfterPill });

  // 1f. Real-world web patterns (Shadow DOM, mixed containers, <br><br>, drop-caps, tables,
  //     display:contents, flex, sr-only/icons, Japanese, SPA updates) and strict code skipping.
  const rwUrl = `http://127.0.0.1:${sitePort}/realworld.html`;
  const rw = await openTab(rwUrl);
  await sleep(1000);
  await clickIcon(rw.url);
  await sleep(2000);
  await evalIn(rw.page, "window.scrollTo(0, document.body.scrollHeight); true");
  await sleep(2000);
  const rwState = await evalIn(rw.page, `(() => {
    const tr = (id) => document.getElementById(id)?.querySelector('.mt-tr')?.textContent ?? null;
    const trCode = (id) => [...(document.getElementById(id)?.querySelectorAll('.mt-tr .mt-tr-code') ?? [])].map((n) => n.textContent);
    const hasTr = (id) => document.getElementById(id)?.querySelector('.mt-tr') !== null;
    const mixedLi = document.getElementById('mixed-li');
    const directChildren = [...mixedLi.children];
    const mtIdx = directChildren.findIndex((c) => c.classList.contains('mt-tr'));
    const ulIdx = directChildren.findIndex((c) => c.tagName === 'UL');
    const shadow = document.getElementById('shadow-host').shadowRoot;
    const shadowP = shadow.querySelector('#shadow-p .mt-tr');
    const closedP = window.__closedShadow?.querySelector('#closed-p .mt-tr') ?? null;
    return {
      inlineCode: tr('inline-code'),
      inlineCodeSpans: trCode('inline-code'),
      monoInline: tr('mono-inline-p'),
      monoInlineSpans: trCode('mono-inline-p'),
      onlyCode: hasTr('only-code'),
      inlineMath: tr('inline-math'),
      inlineMathHasKatex: document.querySelector('#inline-math .mt-tr .katex') !== null,
      displayMath: hasTr('display-math'),
      codeBlocksSkipped: !['gh-code', 'cm-code', 'hljs-code', 'notion-code', 'styled-pre-code', 'raw-cli', 'raw-json', 'raw-url', 'raw-ident', 'raw-file', 'raw-py', 'lang-badge'].some(hasTr),
      codeBlockDetails: Object.fromEntries(['gh-code', 'cm-code', 'hljs-code', 'notion-code', 'styled-pre-code', 'raw-cli', 'raw-json', 'raw-url', 'raw-ident', 'raw-file', 'raw-py', 'lang-badge'].map((id) => [id, hasTr(id)])),
      techProse: tr('tech-prose'),
      hashProse: tr('hash-prose'),
      slashProse: tr('slash-prose'),
      mixedLiDirect: directChildren[mtIdx]?.textContent ?? null,
      mixedLiBeforeUl: mtIdx !== -1 && ulIdx !== -1 && mtIdx < ulIdx,
      nestedLi: tr('nested-li'),
      brParas: [...document.querySelectorAll('#br-paras > .mt-tr')].map((n) => n.textContent),
      dropcap: tr('dropcap'),
      th1: tr('th1'),
      td1: tr('td1'),
      sum1: tr('sum1'),
      detP: tr('det-p'),
      figcap: tr('figcap'),
      inContents: tr('in-contents'),
      flexA: tr('flex-a'),
      flexB: tr('flex-b'),
      withSr: tr('with-sr'),
      hiddenSkipped: !hasTr('hidden-p') && !hasTr('aria-hidden-p'),
      ja: tr('ja'),
      spaInitial: tr('spa-title'),
      shadowP: shadowP?.textContent ?? null,
      shadowVisible: shadowP ? getComputedStyle(shadowP).display !== 'none' : false,
      shadowPre: shadow.querySelector('#shadow-pre .mt-tr') !== null,
      closedP: closedP?.textContent ?? null,
    };
  })()`);
  check("inline <code>/<kbd> preserved verbatim inside translated prose",
    rwState.inlineCode === "【译】Run npm install and press Ctrl+C." &&
      JSON.stringify(rwState.inlineCodeSpans) === JSON.stringify(["npm install", "Ctrl+C"]),
    { text: rwState.inlineCode, spans: rwState.inlineCodeSpans });
  check("inline monospace span preserved verbatim inside translated prose",
    rwState.monoInline === "【译】Set CUDA_VISIBLE_DEVICES=0 first." &&
      JSON.stringify(rwState.monoInlineSpans) === JSON.stringify(["CUDA_VISIBLE_DEVICES=0"]),
    { text: rwState.monoInline, spans: rwState.monoInlineSpans });
  check("paragraph containing only inline code is skipped", !rwState.onlyCode);
  check("inline math cloned into translation and display math skipped",
    rwState.inlineMath?.startsWith("【译】Where ") && rwState.inlineMathHasKatex && !rwState.displayMath,
    { inlineMath: rwState.inlineMath, hasKatex: rwState.inlineMathHasKatex, displayMath: rwState.displayMath });
  check("all code editors, styled monospace blocks, raw CLI/JSON/URL/code, and lang badges skipped",
    rwState.codeBlocksSkipped, rwState.codeBlockDetails);
  check("technical prose, #1 prose, and slash phrases are still translated",
    rwState.techProse?.startsWith("【译】Python functions") && rwState.hashProse?.startsWith("【译】#1 reason") &&
      rwState.slashProse === "【译】input/output",
    { techProse: rwState.techProse, hashProse: rwState.hashProse, slashProse: rwState.slashProse });
  check("mixed-content parent list item translates before nested list",
    rwState.mixedLiBeforeUl && rwState.mixedLiDirect?.startsWith("【译】Parent list item") && rwState.nestedLi === "【译】Nested child list item",
    { direct: rwState.mixedLiDirect, beforeUl: rwState.mixedLiBeforeUl, nested: rwState.nestedLi });
  check("double-<br> paragraphs split into separate inline translations",
    rwState.brParas.length === 2 && rwState.brParas[0].startsWith("【译】First paragraph") && rwState.brParas[1].startsWith("【译】Second paragraph"),
    rwState.brParas);
  check("drop-cap paragraph, table, details/summary, figcaption, display:contents, and flex cards translated",
    rwState.dropcap?.startsWith("【译】The quick fox") && rwState.th1 === "【译】Metric name" &&
      rwState.td1?.startsWith("【译】Latency stays") && rwState.sum1 === "【译】Show advanced configuration" &&
      rwState.detP?.startsWith("【译】Details body") && rwState.figcap?.startsWith("【译】Optical layout") &&
      rwState.inContents?.startsWith("【译】Paragraph inside") && rwState.flexA === "【译】First card title" &&
      rwState.flexB === "【译】Second card description",
    { dropcap: rwState.dropcap, th1: rwState.th1, sum1: rwState.sum1, inContents: rwState.inContents, flexA: rwState.flexA });
  check("sr-only, icon-font, display:none and aria-hidden excluded from translation",
    rwState.withSr === "【译】Visible heading link text" && rwState.hiddenSkipped,
    { withSr: rwState.withSr, hiddenSkipped: rwState.hiddenSkipped });
  check("Japanese text (Kanji + Kana) is translated into Chinese",
    rwState.ja === "【译】東京の天気は晴れです。", rwState.ja);
  check("open and closed Shadow DOM translate prose and skip <pre><code>",
    rwState.shadowP?.startsWith("【译】Text inside an open shadow") && rwState.shadowVisible && !rwState.shadowPre &&
      rwState.closedP?.startsWith("【译】Text inside a closed shadow"),
    { shadowP: rwState.shadowP, shadowVisible: rwState.shadowVisible, shadowPre: rwState.shadowPre, closedP: rwState.closedP });
  // Toggle hides Shadow DOM translations too, and re-toggling brings them back.
  await clickIcon(rw.url);
  await sleep(500);
  const shadowOff = await evalIn(rw.page, "getComputedStyle(document.getElementById('shadow-host').shadowRoot.querySelector('#shadow-p .mt-tr')).display");
  await clickIcon(rw.url);
  await sleep(500);
  const shadowOn = await evalIn(rw.page, "getComputedStyle(document.getElementById('shadow-host').shadowRoot.querySelector('#shadow-p .mt-tr')).display");
  check("toggling hides and restores Shadow DOM translations", shadowOff === "none" && shadowOn !== "none", { shadowOff, shadowOn });
  // SPA in-place text update (both characterData and textContent replacement) re-translates cleanly.
  await evalIn(rw.page, "document.getElementById('spa-title').firstChild.nodeValue = 'Updated analytics overview'; true");
  await sleep(1800);
  const spaCharData = await evalIn(rw.page, "document.querySelector('#spa-title .mt-tr')?.textContent ?? null");
  await evalIn(rw.page, "document.getElementById('spa-title').textContent = 'Replaced route heading'; true");
  await sleep(1800);
  const spaReplaced = await evalIn(rw.page, "document.querySelector('#spa-title .mt-tr')?.textContent ?? null");
  check("SPA in-place text mutation and textContent replacement re-translate cleanly",
    rwState.spaInitial === "【译】Initial dashboard heading" &&
      spaCharData === "【译】Updated analytics overview" &&
      spaReplaced === "【译】Replaced route heading",
    { initial: rwState.spaInitial, charData: spaCharData, replaced: spaReplaced });

  // 2. Model breaks the JSON-array contract: per-item fallback still fills every paragraph.
  await setConfig(`http://127.0.0.1:${mockPort}/bad/v1`);
  const bad = await openAndTranslate("bad");
  await sleep(4000);
  const badState = await evalIn(bad.page, pageState);
  check("non-JSON batch reply falls back to per-item requests", badState.h1 === "【译】The quiet history of lighthouses" && badState.translated > 5, { translated: badState.translated });

  // 3. Rejected key: user sees an error toast, nothing is inserted.
  await setConfig(`http://127.0.0.1:${mockPort}/deny/v1`);
  const deny = await openAndTranslate("deny");
  await sleep(2500);
  const denyState = await evalIn(deny.page, pageState);
  const denyBadge = await badgeOf(deny.url);
  const denyPill = await evalIn(deny.page, pillState);
  check("HTTP 401 shows an error toast, ! badge, and error pill",
    denyState.toast?.includes("HTTP 401") && denyState.translated === 0 &&
      denyBadge.text === "!" && denyPill?.state === "error" && denyPill?.label === "翻译失败",
    { toast: denyState.toast, badge: denyBadge, pill: denyPill });

  // 4. Options page: loads saved values and the test button reaches the API.
  await setConfig(`http://127.0.0.1:${mockPort}/v1`);
  await send("Target.createTarget", { url: `chrome-extension://${extId}/options.html` });
  const options = await sessionFor((s) => s.type === "page" && s.url.endsWith("/options.html"));
  await sleep(800);
  const form = await evalIn(options, `({apiUrl: apiUrl.value, model: model.value, key: apiKey.value.length, keyType: apiKey.type, preset: preset.value,
    inputs: document.querySelectorAll('input,select').length})`);
  check("options show only provider (preset, URL, model) and API key", form.inputs === 4 && form.apiUrl.endsWith("/v1") && form.keyType === "password", form);
  await evalIn(options, "document.getElementById('test').click()", true);
  await sleep(1500);
  await shoot(options, "screenshot-options.png");
  const status = await evalIn(options, "document.getElementById('status').textContent");
  check("test-connection button succeeds", status.startsWith("连接成功"), status);
  await evalIn(options, "preset.value = 'openai'; preset.dispatchEvent(new Event('change')); [apiUrl.value, model.value]").then((v) =>
    check("OpenAI preset fills URL and model", v[0] === "https://api.openai.com/v1" && v[1] === "gpt-4o-mini", v));
  await evalIn(options, "preset.value = 'deepseek'; preset.dispatchEvent(new Event('change')); [apiUrl.value, model.value]").then((v) =>
    check("DeepSeek preset fills URL and model", v[0] === "https://api.deepseek.com" && v[1] === "deepseek-flash", v));

  // 5. Provider-specific request fields: DeepSeek gets thinking disabled, nobody else gets the field.
  const deepseek = await evalIn(sw, `buildRequest(["x"], {apiUrl: "https://api.deepseek.com", model: "deepseek-flash"})`);
  check("DeepSeek request goes to /chat/completions with thinking disabled",
    deepseek.endpoint === "https://api.deepseek.com/chat/completions" && deepseek.body.thinking?.type === "disabled", deepseek.endpoint);
  const others = await evalIn(sw, `["https://api.openai.com/v1", "https://openrouter.ai/api/v1", "http://127.0.0.1:18080/v1"]
    .map((apiUrl) => buildRequest(["x"], {apiUrl, model: "m"}).body).filter((b) => "thinking" in b).length`);
  check("other providers' requests carry no thinking field", others === 0);

  // 5b. Verify via mock API log that no code snippet or inline code text was ever sent to the LLM.
  const sentTexts = readFileSync(join(shotDir, "mock.log"), "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .flatMap((line) => JSON.parse(line).texts ?? []);
  const forbiddenCode = [
    "npm install", "Ctrl+C", "CUDA_VISIBLE_DEVICES=0", "rotate(lens, 360)", "loadConfig",
    "train_step", "SELECT id, title", "docker compose", "console.log", "pip install",
    "scaled_dot_product_attention", "extension/content.js", "def forward", "shadowSecret",
    "kernel_launch", "gdocs_sync", "sync_gallery", "arrow_forward", "Screen reader hint",
  ];
  const leaked = forbiddenCode.filter((snippet) => sentTexts.some((t) => t.includes(snippet)));
  check("no code, inline code, icon ligature, or sr-only text was sent to the LLM", leaked.length === 0, leaked);

  // 6. Network: the extension and test pages talked to nothing but the local servers
  // (docs.google.com and other.test resolve to 127.0.0.1 through --host-resolver-rules).
  const external = requests.filter((r) => !/^(https?:\/\/(127\.0\.0\.1|localhost|other\.test|docs\.google\.com)[:/]|chrome-extension:|data:|about:)/.test(r.url));
  check("no request left the machine", external.length === 0, external.slice(0, 5));
} catch (error) {
  check("test harness", false, String(error));
}

result.passed = checks.filter((c) => c.ok).length;
result.failed = checks.filter((c) => !c.ok).length;
result.requests = requests.length;
writeFileSync(outJson, JSON.stringify(result, null, 2));
ws.close();
proc.kill("SIGTERM");
await sleep(1000);
rmSync(work, { recursive: true, force: true });
console.log(`${result.passed} passed, ${result.failed} failed -> ${outJson}`);
process.exit(result.failed ? 1 : 0);
