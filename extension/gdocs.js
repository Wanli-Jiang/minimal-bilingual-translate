// Google Docs in-page bilingual reader sidebar (Option A).
// Fetches same-origin HTML export (/export?format=html) with automatic fallback to /mobilebasic,
// sanitizes it inside an isolated Shadow DOM drawer on the right side of the editor, and runs
// the shared bilingual + code-preserving translation engine without leaving the document.
(() => {
  if (window.__minimalGDocs) {
    window.__minimalGDocs.toggleDrawer();
    return;
  }

  const engine = window.__minimalTranslateEngine;
  if (!engine) return;

  function buildDocUrls() {
    const url = new URL(location.href);
    const match = url.pathname.match(/^\/document\/(u\/\d+\/)?d\/([\w-]{20,})(?:\/([^/]*))?/);
    if (!match) return null;
    const prefix = `/document/${match[1] ?? ""}d/${match[2]}`;
    const docTab = url.searchParams.get("tab");
    const exportUrl = new URL(`${prefix}/export`, url.origin);
    exportUrl.searchParams.set("format", "html");
    if (docTab) exportUrl.searchParams.set("tab", docTab);
    const basicUrl = new URL(`${prefix}/mobilebasic`, url.origin);
    if (docTab) basicUrl.searchParams.set("tab", docTab);
    return { exportUrl: exportUrl.href, basicUrl: basicUrl.href };
  }

  let urls = buildDocUrls();
  if (!urls) return;

  // Strip potentially unsafe CSS constructs before scoping exported styles inside Shadow DOM.
  function sanitizeCss(raw) {
    const cleaned = raw
      .replace(/@import\b[^;]*;?/gi, "")
      .replace(/expression\s*\([^)]*\)/gi, "")
      .replace(/url\s*\(\s*['"]?\s*(?:javascript|vbscript|data\s*:\s*text\/html)[^)]*\)/gi, "none");
    // Rewrite body selectors so exported page styles stay scoped to .mt-gd-doc.
    return cleaned.replace(/(^|[},\s])body(?=[\s.{:#[,]|$)/gi, "$1.mt-gd-doc");
  }

  const SAFE_URL_RE = /^(?:https?:|mailto:|#|data:image\/(?:png|jpe?g|gif|webp|bmp);base64,)/i;
  const DROP_TAGS = new Set([
    "SCRIPT", "NOSCRIPT", "IFRAME", "FRAME", "FRAMESET", "OBJECT", "EMBED", "APPLET",
    "BASE", "LINK", "META", "TITLE", "STYLE", "FORM", "INPUT", "TEXTAREA", "SELECT", "BUTTON",
  ]);

  function sanitizeDocHtml(html) {
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const title = parsed.title?.replace(/\s*-\s*Google Docs\s*$/i, "").trim() || document.title.replace(/\s*-\s*Google Docs\s*$/i, "").trim() || "Google Docs";
    const cssChunks = [...parsed.querySelectorAll("style")].map((s) => sanitizeCss(s.textContent || ""));

    const wrapper = document.createElement("div");
    wrapper.className = "mt-gd-doc";

    function cloneSafe(node) {
      if (node.nodeType === Node.TEXT_NODE) return document.createTextNode(node.nodeValue);
      if (node.nodeType !== Node.ELEMENT_NODE) return null;
      if (DROP_TAGS.has(node.tagName)) return null;

      const el = document.createElement(node.tagName);
      for (const attr of node.attributes) {
        const name = attr.name.toLowerCase();
        const val = attr.value.trim();
        if (name.startsWith("on") || name === "srcdoc" || name === "formaction" || name === "xlink:href") continue;
        if (name === "href" || name === "src") {
          if (!SAFE_URL_RE.test(val)) continue;
        }
        el.setAttribute(attr.name, attr.value);
      }
      if (el.tagName === "A") {
        const href = el.getAttribute("href") || "";
        if (/^https?:/i.test(href)) {
          el.setAttribute("target", "_blank");
          el.setAttribute("rel", "noopener noreferrer");
        }
      }
      for (const child of node.childNodes) {
        const safeChild = cloneSafe(child);
        if (safeChild) el.append(safeChild);
      }
      return el;
    }

    for (const child of parsed.body?.childNodes ?? []) {
      const safe = cloneSafe(child);
      if (safe) wrapper.append(safe);
    }

    return { title, css: cssChunks.join("\n"), wrapper };
  }

  async function fetchHtml(url) {
    const res = await fetch(url, { credentials: "include", cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const contentType = res.headers.get("content-type") || "";
    if (!/text\/html|application\/xhtml/i.test(contentType)) throw new Error("非 HTML 响应");
    const html = await res.text();
    if (!html || html.trim().length < 20) throw new Error("文档内容为空");
    return html;
  }

  async function fetchDocument() {
    try {
      const html = await fetchHtml(urls.exportUrl);
      const doc = sanitizeDocHtml(html);
      if (doc.wrapper.textContent.trim().length > 0) return { ...doc, source: "HTML 导出" };
    } catch {
      // Export disabled (e.g. Workspace 403) or unavailable -> fall back to /mobilebasic.
    }
    const html = await fetchHtml(urls.basicUrl);
    const doc = sanitizeDocHtml(html);
    if (!doc.wrapper.textContent.trim()) throw new Error("文档中没有找到可翻译的正文");
    return { ...doc, source: "MobileBasic" };
  }

  // Build isolated Shadow DOM sidebar.
  const host = document.createElement("div");
  host.id = "mt-gdocs-drawer";
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `
    <style>
      :host { all: initial; }
      .drawer {
        position: fixed; top: 0; right: 0; bottom: 0; z-index: 2147483645;
        width: clamp(380px, 44vw, 680px); max-width: 92vw; min-width: 320px;
        display: flex; flex-direction: column;
        background: #ffffff; color: #1f2328;
        border-left: 1px solid #d0d7de; box-shadow: -6px 0 28px #00000024;
        font: 14px/1.6 system-ui, -apple-system, sans-serif;
      }
      .drawer.wide { width: min(920px, 82vw); }
      .drawer[hidden] { display: none; }
      .resizer {
        position: absolute; top: 0; left: -4px; bottom: 0; width: 8px;
        cursor: ew-resize; z-index: 2;
      }
      .resizer:hover { background: #0969da28; }
      .header {
        flex: none; display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
        padding: 10px 12px; border-bottom: 1px solid #d0d7de; background: #f6f8fa;
      }
      .title-wrap { flex: 1; min-width: 140px; display: flex; align-items: center; gap: 6px; overflow: hidden; }
      .title { font-weight: 600; font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .badge {
        flex: none; font-size: 11px; padding: 1px 6px; border-radius: 999px;
        border: 1px solid #d0d7de; color: #57606a; background: #fff;
      }
      .status { display: inline-flex; align-items: center; gap: 5px; font-size: 12px; color: #57606a; }
      .dot { width: 7px; height: 7px; border-radius: 50%; background: #656d76; flex: none; }
      .status[data-state="loading"] .dot { background: #0969da; }
      .status[data-state="on"] .dot { background: #1a7f37; }
      .status[data-state="error"] .dot { background: #b42318; }
      .actions { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
      .btn {
        font: 12px/1.2 system-ui, sans-serif; padding: 4px 8px; border-radius: 6px;
        border: 1px solid #d0d7de; background: #fff; color: #1f2328; cursor: pointer;
        text-decoration: none; display: inline-flex; align-items: center;
      }
      .btn:hover { background: #eaeef2; }
      .btn[aria-pressed="true"] { background: #ddf4ff; border-color: #54aeff; color: #0969da; }
      .outline-bar {
        flex: none; max-height: 220px; overflow-y: auto;
        padding: 8px 12px; border-bottom: 1px solid #d0d7de; background: #fafbfc;
      }
      .outline-bar[hidden] { display: none; }
      .outline-bar button {
        display: block; width: 100%; text-align: left; border: 0; background: transparent;
        padding: 3px 6px; border-radius: 4px; color: #1f2328; font: 12px/1.45 system-ui, sans-serif;
        cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      .outline-bar button:hover { background: #eaeef2; }
      .scroller { flex: 1; overflow-y: auto; overflow-x: auto; padding: 20px 24px 48px; background: #fff; }
      .msg { padding: 24px 8px; color: #57606a; font-size: 13px; }
      .msg.err { color: #b42318; }
      .msg a { color: #0969da; }
      .mt-gd-doc {
        max-width: none !important; width: auto !important; margin: 0 !important; padding: 0 !important;
        background: transparent !important; color: #1f2328; font-size: 14px; line-height: 1.65;
      }
      .mt-gd-doc img { max-width: 100%; height: auto; }
      .mt-gd-doc table { max-width: 100%; border-collapse: collapse; }
      .mt-gd-doc td, .mt-gd-doc th { vertical-align: top; }
      @media (prefers-color-scheme: dark) {
        .header { background: #161b22; border-color: #30363d; color: #e6edf3; }
        .badge { background: #0d1117; border-color: #30363d; color: #9198a1; }
        .status { color: #9198a1; }
        .btn { background: #21262d; border-color: #30363d; color: #e6edf3; }
        .btn:hover { background: #30363d; }
        .btn[aria-pressed="true"] { background: #1f3a5c; border-color: #4493f8; color: #79c0ff; }
        .outline-bar { background: #0d1117; border-color: #30363d; }
        .outline-bar button { color: #e6edf3; }
        .outline-bar button:hover { background: #21262d; }
      }
    </style>
    <style id="doc-css"></style>
    <aside class="drawer" role="complementary" aria-label="Google Docs 双语翻译">
      <div class="resizer" title="拖动调整宽度"></div>
      <div class="header">
        <div class="title-wrap">
          <span class="title">Google Docs</span>
          <span class="badge" hidden></span>
          <span class="status" data-state="loading"><span class="dot"></span><span class="status-text">加载中…</span></span>
        </div>
        <div class="actions">
          <button type="button" class="btn outline-btn" hidden>目录</button>
          <button type="button" class="btn toggle-tr-btn" aria-pressed="true" title="切换双语 / 原文">双语</button>
          <button type="button" class="btn refresh-btn" title="重新拉取文档最新内容并翻译">刷新</button>
          <button type="button" class="btn width-btn" title="切换宽屏 / 窄屏">宽屏</button>
          <a class="btn open-basic" target="_blank" rel="noopener noreferrer" title="在新标签页打开只读 HTML 视图">新标签页</a>
          <button type="button" class="btn close-btn" title="收起侧栏（再次点图标恢复）">×</button>
        </div>
      </div>
      <nav class="outline-bar" aria-label="文档目录" hidden></nav>
      <div class="scroller"><div class="msg">正在加载文档内容…</div></div>
    </aside>`;
  document.documentElement.append(host);

  const drawer = shadow.querySelector(".drawer");
  const resizer = shadow.querySelector(".resizer");
  const docCss = shadow.getElementById("doc-css");
  const titleEl = shadow.querySelector(".title");
  const badgeEl = shadow.querySelector(".badge");
  const statusEl = shadow.querySelector(".status");
  const statusText = shadow.querySelector(".status-text");
  const outlineBtn = shadow.querySelector(".outline-btn");
  const outlineBar = shadow.querySelector(".outline-bar");
  const toggleTrBtn = shadow.querySelector(".toggle-tr-btn");
  const refreshBtn = shadow.querySelector(".refresh-btn");
  const widthBtn = shadow.querySelector(".width-btn");
  const openBasicLink = shadow.querySelector(".open-basic");
  const closeBtn = shadow.querySelector(".close-btn");
  const scroller = shadow.querySelector(".scroller");

  openBasicLink.href = urls.basicUrl;

  let session = null;
  let drawerOpen = true;
  let bilingualOn = true;
  let loadSeq = 0;

  function setHeaderStatus(state, text) {
    statusEl.dataset.state = state;
    statusText.textContent = text;
  }

  function updateToolbarBadge(status, target = "zh") {
    chrome.runtime.sendMessage({ type: "status", status, target }).catch(() => {});
  }

  function handleEngineStatus({ status, target, enabled }) {
    bilingualOn = enabled;
    toggleTrBtn.setAttribute("aria-pressed", String(enabled));
    toggleTrBtn.textContent = enabled ? "双语" : "原文";
    if (!drawerOpen) {
      updateToolbarBadge("off", target);
      return;
    }
    if (status === "loading") setHeaderStatus("loading", "翻译中…");
    else if (status === "on") setHeaderStatus("on", target === "en" ? "双语 · 译为英文" : "双语 · 译为中文");
    else if (status === "error") setHeaderStatus("error", "翻译失败");
    else if (status === "off") setHeaderStatus("off", "原文");
    else setHeaderStatus("loading", "就绪");
    updateToolbarBadge(status, target);
  }

  function buildOutline(docRoot) {
    outlineBar.textContent = "";
    const headings = [...docRoot.querySelectorAll("h1, h2, h3, h4")].filter((h) => h.textContent.trim());
    if (!headings.length) {
      outlineBtn.hidden = true;
      outlineBar.hidden = true;
      return;
    }
    outlineBtn.hidden = false;
    for (const h of headings) {
      const level = Number(h.tagName[1]) || 1;
      const item = document.createElement("button");
      item.type = "button";
      item.style.paddingLeft = `${6 + (level - 1) * 12}px`;
      item.textContent = h.textContent.trim();
      item.addEventListener("click", () => {
        h.scrollIntoView({ behavior: "smooth", block: "start" });
        outlineBar.hidden = true;
      });
      outlineBar.append(item);
    }
  }

  // Handle internal #anchor links inside the drawer smoothly instead of navigating the editor.
  scroller.addEventListener("click", (event) => {
    const a = event.target instanceof Element ? event.target.closest("a[href^='#']") : null;
    if (!a) return;
    const id = a.getAttribute("href").slice(1);
    const target = id ? shadow.getElementById(id) : null;
    if (target) {
      event.preventDefault();
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  });

  async function loadAndTranslate() {
    const seq = ++loadSeq;
    urls = buildDocUrls() ?? urls;
    openBasicLink.href = urls.basicUrl;
    session?.destroy();
    session = null;
    outlineBar.hidden = true;
    outlineBtn.hidden = true;
    setHeaderStatus("loading", "正在加载文档…");
    updateToolbarBadge("loading");
    scroller.innerHTML = `<div class="msg">正在加载文档内容…</div>`;

    let doc;
    try {
      doc = await fetchDocument();
    } catch (error) {
      if (seq !== loadSeq) return;
      setHeaderStatus("error", "加载失败");
      updateToolbarBadge("error");
      scroller.innerHTML = "";
      const box = document.createElement("div");
      box.className = "msg err";
      box.textContent = `无法读取文档内容（${error?.message ?? error}）。`;
      const a = document.createElement("a");
      a.href = urls.basicUrl;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = "尝试在新标签页打开只读视图";
      box.append(" ", a);
      scroller.append(box);
      return;
    }
    if (seq !== loadSeq) return;

    titleEl.textContent = doc.title;
    badgeEl.textContent = doc.source;
    badgeEl.hidden = false;
    docCss.textContent = doc.css;
    scroller.innerHTML = "";
    scroller.append(doc.wrapper);
    buildOutline(doc.wrapper);

    session = engine.mount(doc.wrapper, {
      scrollRoot: scroller,
      shadowRoot: shadow,
      toggleClassTarget: drawer,
      observeRoot: doc.wrapper,
      showStatusPill: false,
      reportBadge: false,
      onStatus: handleEngineStatus,
    });
    if (!bilingualOn) session.setEnabled(false, { showOffHint: false });
  }

  function setDrawerOpen(open) {
    drawerOpen = Boolean(open);
    drawer.hidden = !drawerOpen;
    if (!drawerOpen) {
      updateToolbarBadge("off");
      return;
    }
    if (session) {
      const st = session.getState();
      handleEngineStatus(st);
    } else {
      loadAndTranslate();
    }
  }

  function toggleDrawer() {
    setDrawerOpen(!drawerOpen);
  }

  outlineBtn.addEventListener("click", () => {
    outlineBar.hidden = !outlineBar.hidden;
  });
  toggleTrBtn.addEventListener("click", () => {
    if (!session) return;
    session.toggle();
  });
  refreshBtn.addEventListener("click", () => {
    bilingualOn = true;
    drawer.classList.remove("mt-off");
    loadAndTranslate();
  });
  widthBtn.addEventListener("click", () => {
    const wide = drawer.classList.toggle("wide");
    drawer.style.width = "";
    widthBtn.textContent = wide ? "窄屏" : "宽屏";
  });
  closeBtn.addEventListener("click", () => setDrawerOpen(false));

  // Drag left edge to resize drawer width.
  resizer.addEventListener("mousedown", (event) => {
    event.preventDefault();
    const onMove = (e) => {
      const w = Math.min(Math.max(320, innerWidth - e.clientX), Math.round(innerWidth * 0.92));
      drawer.classList.remove("wide");
      drawer.style.width = `${w}px`;
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  });

  window.__minimalGDocs = { toggleDrawer, setDrawerOpen, refresh: loadAndTranslate };
  loadAndTranslate();
})();
