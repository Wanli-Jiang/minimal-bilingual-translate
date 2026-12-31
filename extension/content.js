// Injected on demand (icon click / Alt+A). First injection starts bilingual translation;
// later injections toggle between bilingual and original-only views.
// On Google Docs editor pages, exposes window.__minimalTranslateEngine for gdocs.js instead of
// scanning the canvas editor chrome directly.
(() => {
  const isGoogleDocsEditor =
    location.origin === "https://docs.google.com" &&
    /^\/document\/(?:u\/\d+\/)?d\/[\w-]{20,}(?:\/(?!mobilebasic(?:\/|$))[^/]*)?/.test(location.pathname);

  if (isGoogleDocsEditor && window.__minimalTranslateEngine) return;
  if (!isGoogleDocsEditor && window.__minimalTranslate) {
    window.__minimalTranslate.toggle();
    return;
  }

  const MARK = "mt-tr";
  const MAX_BATCH_ITEMS = 16;
  const MAX_BATCH_CHARS = 3000;

  // Hard-skip non-content, form controls, editable areas, media, explicit no-translate,
  // pure code blocks/editors/viewers, and display-math containers.
  const HARD_SKIP_SELECTOR =
    "script,style,noscript,template,textarea,input,select,option,optgroup,button," +
    "svg,canvas,iframe,frame,frameset,object,embed,audio,video,map,area,head,title,meta,link,progress,meter," +
    "[contenteditable=''],[contenteditable='true'],[contenteditable='plaintext-only']," +
    "[translate='no'],.notranslate,[aria-hidden='true'],[hidden]," +
    "pre,xmp,listing,plaintext," +
    ".hljs,.prism-code,.shiki,.CodeMirror,.cm-editor,.monaco-editor,.ace_editor,.syntaxhighlighter,.prettyprint," +
    ".codehilite,.sourceCode,.mw-highlight,.linenodiv,.line-numbers-rows,.code-gutter,.ace_gutter,.cm-gutters," +
    ".blob-code,.blob-code-inner,.blob-num,.blob-wrapper,.react-code-text,.react-code-lines,.react-code-file-contents," +
    ".react-file-line,.diff-line-code,.diff-text-inner,.sig-object," +
    ".code-block,.codeblock,[data-code-block],[data-testid='code-block']," +
    ".notion-code-block,.NotionCodeBlock,[data-block-type='code']," +
    ".ql-code-block,.ql-code-block-container,.c-mrkdwn__pre," +
    ".katex-display,.MathJax_Display,.MathJax_Preview,mjx-container[display='true'],.ltx_equation,.ltx_equationgroup," +
    `.${MARK}`;

  // Inline code / math elements kept verbatim inside translated prose via placeholders.
  // If a block consists solely of these, it has no remaining prose and is skipped entirely.
  const INLINE_CODE_SELECTOR = "code,kbd,samp,var,tt,[role='code'],.c-mrkdwn__code,.inline-code,[data-testid='inline-code']";
  const INLINE_MATH_SELECTOR = "math,.katex,.MathJax,mjx-container,.mwe-math-element";
  const INLINE_PROTECT_SELECTOR = `${INLINE_CODE_SELECTOR},${INLINE_MATH_SELECTOR}`;

  const ICON_SELECTOR =
    ".material-icons,.material-icons-outlined,.material-icons-round,.material-icons-sharp,.material-icons-two-tone," +
    "[class*='material-symbols'],.fa,.fas,.far,.fab,.fal,.fad,.codicon,.octicon,.bi,.lucide";

  const SR_ONLY_SELECTOR = ".sr-only,.visually-hidden,.screen-reader-text,.a11y-hidden,.u-visuallyHidden";

  const CODE_CLASS_RE =
    /(?:^|[\s_-])(?:code[-_]?block|codeblock|code[-_]?snippet|code[-_]?line|code[-_]?lines|code[-_]?view|code[-_]?cell|source[-_]?code|syntax[-_]?highlight(?:er)?|hljs|prism[-_]?code|shiki|codemirror|monaco[-_]?editor|ace[-_]?editor|blob[-_]?code|diff[-_]?code|code[-_]?editor|code[-_]?listing|terminal[-_]?output)(?:$|[\s_-])/i;

  const MONOSPACE_RE =
    /(?:^|,)\s*['"]?(?:ui-monospace|monospace|sf\s*mono|sfmono-regular|menlo|monaco|consolas|courier(?:\s+new)?|fira\s*code|jetbrains\s*mono|source\s*code\s*pro|cascadia\s*(?:code|mono)|dejavu\s*sans\s*mono|liberation\s*mono|roboto\s*mono|ubuntu\s*mono|ibm\s*plex\s*mono|inconsolata|hack|iosevka|droid\s*sans\s*mono|geist\s*mono|commit\s*mono|berkeley\s*mono)['"]?\s*(?:,|$)/i;

  const ICON_FONT_RE =
    /(?:material\s*(?:icons|symbols)|font\s*awesome|fontawesome|codicon|octicon|icomoon|dashicons|bootstrap-icons|remixicon|feather|ionicons|glyphicons)/i;

  const BLOCK_TAGS = new Set([
    "ADDRESS", "ARTICLE", "ASIDE", "BLOCKQUOTE", "BODY", "CAPTION", "DD", "DETAILS", "DIALOG", "DIV", "DL", "DT",
    "FIELDSET", "FIGCAPTION", "FIGURE", "FOOTER", "FORM", "H1", "H2", "H3", "H4", "H5", "H6", "HEADER", "HGROUP",
    "HR", "LI", "MAIN", "NAV", "OL", "P", "SEARCH", "SECTION", "SUMMARY", "TABLE", "TBODY", "TD", "TFOOT", "TH",
    "THEAD", "TR", "UL",
  ]);
  const INLINE_TAGS = new Set([
    "A", "ABBR", "B", "BDI", "BDO", "BR", "CITE", "CODE", "DATA", "DEL", "DFN", "EM", "FONT", "I", "INS", "KBD",
    "LABEL", "MARK", "Q", "RB", "RP", "RT", "RTC", "RUBY", "S", "SAMP", "SMALL", "SPAN", "STRONG", "SUB", "SUP",
    "TIME", "TT", "U", "VAR", "WBR",
  ]);
  const STRUCTURAL_CONTAINER_TAGS = new Set(["HTML", "BODY", "TABLE", "THEAD", "TBODY", "TFOOT", "TR", "UL", "OL", "DL", "SELECT"]);

  const CODE_LANG_RE =
    /^(?:abap|ada|apache|apex|applescript|arduino|armasm|asciidoc|asm|assembly|awk|bash|basic|batch|bibtex|c|c#|c\+\+|clojure|cmake|cobol|coffeescript|cpp|crystal|csharp|css|csv|cuda|cu|cython|d|dart|delphi|diff|django|dockerfile|docker|dos|elixir|elm|erlang|f#|fish|fortran|fsharp|glsl|go|golang|graphql|groovy|handlebars|haskell|hcl|hlsl|html|http|ini|java|javascript|jinja|jq|js|json|json5|jsonc|jsx|julia|kotlin|latex|less|lisp|llvm|lua|makefile|make|markdown|matlab|md|mermaid|mips|ml|mojo|nasm|nginx|nim|nix|objc|objective-c|ocaml|pascal|patch|perl|php|plaintext|plsql|powershell|prisma|prolog|properties|proto|protobuf|ps1|ptx|pug|py|python|r|racket|regex|rst|ruby|rust|sass|scala|scheme|scss|sh|shell|shellsession|solidity|sparql|sql|svelte|swift|tcl|terraform|tex|text|toml|ts|tsx|twig|txt|typescript|vb|vbnet|verilog|vhdl|vim|vue|wasm|wat|wgsl|xml|yaml|yml|zig|zsh)$/i;

  const HAN = /\p{Script=Han}/gu;
  const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
  const KANA_GLOBAL = /[\p{Script=Hiragana}\p{Script=Katakana}]/gu;
  const LETTER = /\p{L}/u;
  const LETTER_GLOBAL = /\p{L}/gu;

  const URL_OR_EMAIL_RE = /^(?:https?:\/\/|ftp:\/\/|mailto:|www\.)\S+$|^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i;
  const PATH_RE =
    /^(?:~|\.{1,2})?\/[\w.@+-]+(?:\/[\w.@+-]+)*\/?$|^[A-Za-z]:\\[\w.\\ -]+$|^(?:[\w.-]+\/){2,}[\w.-]+(?:\.[a-z0-9]{1,8})?$|^(?:[\w.-]+\/)*[\w.-]+\.(?:js|mjs|cjs|ts|tsx|jsx|py|rs|go|c|h|cc|cpp|cxx|hpp|cu|cuh|ptx|sh|bash|zsh|json|jsonc|yaml|yml|toml|ini|cfg|conf|env|lock|md|mdx|txt|html|css|scss|less|xml|sql|proto|java|kt|swift|rb|php|lua|zig|cmake|gradle|csv|tsv|log|pdf|png|jpg|jpeg|gif|svg|webp|zip|tar|gz|whl)$/i;
  const IDENTIFIER_RE =
    /^(?:--?[a-z0-9][\w-]*|[$@#][\w.-]+|[A-Za-z_]\w*(?:(?:\.|::|->)[A-Za-z_]\w*)+|[a-z][a-z0-9]*(?:_[a-z0-9]+)+|[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+|[a-z][a-z0-9]*[A-Z][a-zA-Z0-9]*|[A-Za-z_]\w*\([^)]*\);?)$/;
  const NUMERIC_UNIT_RE =
    /^[+-]?(?:[$€£¥₹]\s*)?\d[\d,._:/-]*\s*(?:%|px|em|rem|vh|vw|ms|ns|us|µs|s|sec|min|hr|h|d|kb|mb|gb|tb|pb|kib|mib|gib|tib|b|bps|kbps|mbps|gbps|hz|khz|mhz|ghz|fps|tokens?\/s|tok\/s|req\/s|qps|tflops|gflops|w|kw|mw|v|ma|°[cfk]?|k|m|b|x)?$/i;
  const CLI_START_RE =
    /^(?:\$\s+\S|>>>\s+|\.\.\.\s+|(?:sudo|git|npm|npx|pnpm|yarn|bun|pip3?|uv|poetry|conda|brew|apt(?:-get)?|yum|dnf|pacman|cargo|rustc|docker(?:-compose)?|kubectl|helm|terraform|ansible|ssh|scp|rsync|curl|wget|chmod|chown|mkdir|rm|cp|mv|ls|cd|grep|rg|sed|awk|tar|unzip|cmake|ninja|pytest|python3?|node|deno|javac|gcc|g\+\+|clang|nvcc|sbatch|srun|squeue|scancel|nvidia-smi)\s+(?:-[a-zA-Z0-9-]|~?\/|\.\/|[a-z0-9_.-]+(?:\/|\.[a-z0-9]+|@[a-z0-9._-]+)|(?:install|uninstall|add|remove|run|exec|build|push|pull|clone|checkout|commit|merge|rebase|diff|status|log|init|test|apply|plan|get|describe|logs|up|down|ps|start|stop|restart)\b)|(?:export|set)\s+[A-Z_][A-Z0-9_]*=)/;
  const CODE_KEYWORD_LINE_RE =
    /^(?:import\s+(?:[\w*{}\s,]+\s+from\s+|["']|[A-Za-z_][\w.]*(?:\s+as\s+\w+)?$)|from\s+[A-Za-z_.][\w.]*\s+import\s+|export\s+(?:default\s+)?(?:const|let|var|function|class|type|interface|async)\b|(?:const|let|var)\s+[\w{[\], ]+\s*=|(?:async\s+)?function\s+[\w$]*\s*\(|def\s+\w+\s*\(|class\s+[A-Z_]\w*\s*(?:[:(<{]|extends\b|implements\b)|#include\s*[<"]|package\s+[a-z_][\w.]*\s*;?$|using\s+namespace\b|public\s+(?:static\s+)?(?:class|void|int|String)\b|fn\s+\w+\s*\(|impl(?:<[^>]+>)?\s+\w+|struct\s+\w+\s*[{<]|SELECT\s+.+\s+FROM\s+|CREATE\s+TABLE\s+|INSERT\s+INTO\s+|UPDATE\s+\w+\s+SET\s+|DELETE\s+FROM\s+|Traceback \(most recent call last\):|@@\s+-\d+,\d+\s+\+\d+,\d+\s+@@|\/\/\s*\S|\/\*[\s\S]*\*\/$)/;
  const CODE_ASSIGN_OR_CALL_RE =
    /^(?:[A-Za-z_$][\w$.[\]]*\s*(?:=|:=|\+=|-=|\*=|\/=)\s*(?:["'`{[\d(]|[A-Za-z_$][\w$.]*[(.[;]|true\b|false\b|null\b|None\b|undefined\b)|[A-Za-z_$][\w$.]*\([^)]*\)\s*[;{]?|return\s+.+;|throw\s+new\s+\w+|(?:if|for|while)\s*\([^)]+\)\s*\{?)$/;
  const STACK_FRAME_RE = /^\s*(?:at\s+[\w$.<>]+\s+\([^)]+:\d+:\d+\)|File\s+"[^"]+",\s+line\s+\d+)/;

  const SHARED_CSS = `
    .${MARK}{display:var(--mt-display,block);margin:.25em 0 0;opacity:.82;font-weight:inherit;white-space:normal;text-indent:0;word-break:break-word}
    .${MARK}.mt-inline{display:var(--mt-inline-display,inline);margin:0 0 0 .5em}
    .${MARK}-code{font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:.92em}
    .mt-off .${MARK}{display:none!important}`;

  const TOP_CSS = `${SHARED_CSS}
    html.mt-off{--mt-display:none;--mt-inline-display:none}
    html.mt-off .${MARK}{display:none!important}
    #mt-toast{position:fixed;top:12px;right:12px;z-index:2147483647;max-width:360px;padding:10px 14px;
      border-radius:8px;background:#b42318;color:#fff;font:13px/1.4 system-ui,sans-serif;box-shadow:0 4px 16px #0003}
    #mt-toast.mt-info{background:#1f2328}
    #mt-toast a{color:inherit;text-decoration:underline}`;

  function ensureTopStyle() {
    if (document.getElementById("mt-top-style")) return;
    const s = document.createElement("style");
    s.id = "mt-top-style";
    s.textContent = TOP_CSS;
    document.documentElement.append(s);
  }

  function toast(text, { info = false, link = "" } = {}) {
    ensureTopStyle();
    let node = document.getElementById("mt-toast");
    if (!node) {
      node = document.createElement("div");
      node.id = "mt-toast";
      node.addEventListener("click", () => setTimeout(() => node.remove()));
      document.documentElement.append(node);
    }
    node.className = info ? "mt-info" : "";
    node.textContent = text;
    if (link) {
      const a = document.createElement("a");
      a.href = link;
      a.target = "_blank";
      a.rel = "noopener";
      a.textContent = "在新标签页打开";
      node.append(" ", a);
    }
    clearTimeout(node.timer);
    node.timer = setTimeout(() => node.remove(), info ? 15000 : 8000);
  }

  function getShadowRoot(el) {
    try {
      return chrome.dom?.openOrClosedShadowRoot?.(el) ?? el.shadowRoot ?? null;
    } catch {
      return el.shadowRoot ?? null;
    }
  }

  function looksLikeCodeLine(line, allowHashComment = false) {
    const t = line.trim();
    if (!t) return true;
    if (allowHashComment && /^#\s+\S/.test(t)) return true;
    if (URL_OR_EMAIL_RE.test(t) || PATH_RE.test(t) || IDENTIFIER_RE.test(t) || NUMERIC_UNIT_RE.test(t)) return true;
    if (CLI_START_RE.test(t) || CODE_KEYWORD_LINE_RE.test(t) || STACK_FRAME_RE.test(t)) return true;
    if (CODE_ASSIGN_OR_CALL_RE.test(t)) return true;
    if ((t.startsWith("{") && t.endsWith("}")) || (t.startsWith("[") && t.endsWith("]"))) {
      try {
        JSON.parse(t);
        return true;
      } catch {}
    }
    if (/^<\/?[A-Za-z][\w:-]*(?:\s+[^>]*)?\/?>$/.test(t)) return true;
    const codePunct = (t.match(/[{}[\]();=<>|\\/`~$^]/g) || []).length;
    const words = t.match(/[A-Za-z]{2,}/g) || [];
    if (codePunct >= 4 && codePunct / Math.max(t.replace(/\s/g, "").length, 1) > 0.22 && words.length < 8) return true;
    return false;
  }

  function looksLikeCode(text) {
    const t = text.trim();
    if (!t) return true;
    const lines = t.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) return true;
    if (lines.length === 1) return looksLikeCodeLine(lines[0], false);
    const codeLines = lines.filter((l) => looksLikeCodeLine(l, true)).length;
    return codeLines / lines.length >= 0.6;
  }

  function escapeRegex(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function makeTokenFormatter(rawText) {
    let open = "{{";
    let close = "}}";
    while (rawText.includes(open) || rawText.includes(close)) {
      open = `«${open}`;
      close = `${close}»`;
    }
    return { open, close, format: (i) => `${open}${i}${close}` };
  }

  function hasBlockProseChild(el) {
    for (const child of el.children) {
      if (child.tagName === "P" || child.tagName === "ARTICLE" || child.tagName === "SECTION" || /^H[1-6]$/.test(child.tagName)) {
        return true;
      }
    }
    return false;
  }

  function isHardSkipped(el) {
    if (!(el instanceof Element)) return true;
    if (el.id === "mt-toast" || el.id === "mt-selection" || el.id === "mt-status" || el.id === "mt-gdocs-drawer") return true;
    if (el.matches(HARD_SKIP_SELECTOR) || el.matches(ICON_SELECTOR) || el.matches(SR_ONLY_SELECTOR)) return true;
    if (el.isContentEditable) return true;
    if (el.classList.contains("highlight") && el.querySelector("pre, code")) return true;
    const cls = typeof el.className === "string" ? el.className : "";
    if (cls && CODE_CLASS_RE.test(cls) && !hasBlockProseChild(el)) return true;
    return false;
  }

  function isHiddenOrIconStyle(el, style) {
    if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse" || style.opacity === "0") {
      return true;
    }
    if (ICON_FONT_RE.test(style.fontFamily)) return true;
    if (
      (style.position === "absolute" || style.position === "fixed") &&
      style.overflow === "hidden" &&
      parseFloat(style.width) <= 2 &&
      parseFloat(style.height) <= 2
    ) {
      return true;
    }
    return false;
  }

  function hasDistinctCodeBox(style) {
    const bg = style.backgroundColor;
    if (bg && bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent") return true;
    if (parseFloat(style.borderTopWidth) > 0 && parseFloat(style.borderBottomWidth) > 0) return true;
    return false;
  }

  function isBlockBoundary(el, style) {
    if (el.tagName === "BR") return false;
    const display = style.display;
    if (display === "none" || display === "inline") return false;
    if (display === "contents") return true;
    if (style.float !== "none" && INLINE_TAGS.has(el.tagName) && el.textContent.trim().length <= 2) {
      return false;
    }
    if (display === "inline-block" || display === "inline-flex" || display === "inline-grid" || display === "inline-table") {
      for (const child of el.children) {
        if (BLOCK_TAGS.has(child.tagName)) return true;
      }
      return false;
    }
    return true;
  }

  function isCodeLanguageBadge(unit, text) {
    if (!CODE_LANG_RE.test(text)) return false;
    const el = unit.container;
    const cls = typeof el.className === "string" ? el.className : "";
    if (/lang|code|highlight|header|toolbar|badge|fence/i.test(cls)) return true;
    const parent = el.parentElement;
    if (parent && parent.querySelector("pre, code, .hljs, .prism-code, .shiki, .CodeMirror, .cm-editor")) return true;
    return false;
  }

  // Mount an isolated bilingual translation session onto any DOM root (document.body or a Shadow DOM container).
  function mountEngine(rootEl, opts = {}) {
    const {
      scrollRoot = null,
      shadowRoot = null,
      toggleClassTarget = document.documentElement,
      observeRoot = document.documentElement,
      showStatusPill = true,
      reportBadge = true,
      onStatus = null,
    } = opts;

    ensureTopStyle();
    const styledShadows = new WeakSet();
    const observedShadows = new WeakSet();
    const trackedBlocks = new WeakMap();
    const trackedAnchors = new WeakMap();
    const observedUnits = new WeakMap();
    const sampleUnits = [];
    const failedUnits = new Set();
    const queue = [];
    const dirtyRoots = new Set();

    let pageTarget = null;
    let blockCount = 0;
    let translatedCount = 0;
    let inFlight = 0;
    let hadError = false;
    let enabled = true;
    let destroyed = false;
    let flushTimer = 0;
    let rescanTimer = 0;
    let lastError = "";
    let statusHost = null;
    let statusHideTimer = 0;

    const rootStyle = rootEl ? getComputedStyle(rootEl) : null;
    const rootIsMonospace = rootStyle ? MONOSPACE_RE.test(rootStyle.fontFamily) : false;

    function ensureShadowSetup(sr) {
      if (!styledShadows.has(sr)) {
        styledShadows.add(sr);
        const s = document.createElement("style");
        s.textContent = SHARED_CSS;
        sr.append(s);
      }
      if (!observedShadows.has(sr)) {
        observedShadows.add(sr);
        mutations.observe(sr, { childList: true, subtree: true, characterData: true });
      }
    }

    function isMonospaceCodeBlock(el, style) {
      if (!MONOSPACE_RE.test(style.fontFamily)) return false;
      if (hasBlockProseChild(el) || STRUCTURAL_CONTAINER_TAGS.has(el.tagName)) return false;
      const isPreWS = style.whiteSpace === "pre" || style.whiteSpace === "pre-wrap" || style.whiteSpace === "break-spaces";
      if (isPreWS) return true;
      const text = el.textContent.trim();
      if (!text) return false;
      if (looksLikeCode(text)) return true;
      if (!rootIsMonospace && hasDistinctCodeBox(style) && text.length < 2000) return true;
      return false;
    }

    function isInlineProtected(el, style) {
      if (el.matches(INLINE_PROTECT_SELECTOR)) return true;
      if (!rootIsMonospace && MONOSPACE_RE.test(style.fontFamily)) {
        const parentStyle = el.parentElement ? getComputedStyle(el.parentElement) : null;
        const parentMono = parentStyle ? MONOSPACE_RE.test(parentStyle.fontFamily) : false;
        if (!parentMono) {
          const text = el.textContent.trim();
          const wholeParent = el.parentElement && el.parentElement.textContent.trim() === text;
          if (text && (text.length <= 120 || wholeParent || style.whiteSpace.startsWith("pre") || looksLikeCode(text))) {
            return true;
          }
        }
      }
      return false;
    }

    function extractFromNodes(nodes) {
      const parts = [];
      const slots = [];

      function walk(node) {
        if (node.nodeType === Node.TEXT_NODE) {
          if (node.nodeValue) parts.push(node.nodeValue);
          return;
        }
        if (node.nodeType !== Node.ELEMENT_NODE) return;
        if (node.tagName === "BR") {
          parts.push("\n");
          return;
        }
        if (isHardSkipped(node)) return;
        const style = getComputedStyle(node);
        if (isHiddenOrIconStyle(node, style)) return;

        if (isInlineProtected(node, style)) {
          const isMath = node.matches(INLINE_MATH_SELECTOR);
          const text = (node.textContent ?? "").replace(/\s+/g, " ").trim();
          if (!text && !isMath) return;
          const idx = slots.length;
          slots.push(isMath ? { kind: "math", el: node, text } : { kind: "code", text });
          parts.push({ slotIndex: idx });
          return;
        }

        for (const child of node.childNodes) walk(child);
      }

      for (const n of nodes) walk(n);

      const rawJoined = parts.map((p) => (typeof p === "string" ? p : "")).join("");
      const fmt = makeTokenFormatter(rawJoined);

      let full = "";
      let proseOnly = "";
      for (const p of parts) {
        if (typeof p === "string") {
          full += p;
          proseOnly += p;
        } else {
          full += fmt.format(p.slotIndex);
        }
      }

      const normalize = (s) =>
        s
          .replace(/[ \t\r\f\v]+/g, " ")
          .replace(/ *\n */g, "\n")
          .replace(/\n{3,}/g, "\n\n")
          .trim();

      return {
        text: normalize(full),
        proseOnly: normalize(proseOnly),
        slots,
        tokenOpen: fmt.open,
        tokenClose: fmt.close,
      };
    }

    function detectPageTarget(units) {
      let han = 0;
      let kana = 0;
      let letters = 0;
      let sampled = 0;
      for (const unit of units) {
        if (sampled >= 40 || letters >= 2000) break;
        if (!unit.container.isConnected) continue;
        if (unit.kind === "run" && !unit.anchor.isConnected) continue;
        const extracted = extractFromNodes(unit.kind === "block" ? unit.container.childNodes : unit.nodes);
        const clean = extracted.proseOnly.replace(/\s+/g, " ").trim();
        if (clean.length < 2 || !LETTER.test(clean) || looksLikeCode(clean)) continue;
        han += clean.match(HAN)?.length ?? 0;
        kana += clean.match(KANA_GLOBAL)?.length ?? 0;
        letters += clean.match(LETTER_GLOBAL)?.length ?? 0;
        sampled++;
      }
      if (letters === 0) return null;
      if (kana >= 3 && kana / Math.max(han + kana, 1) >= 0.15) return "zh";
      return han / letters >= 0.2 ? "en" : "zh";
    }

    function ensurePageTarget(fallbackUnits) {
      if (pageTarget) return pageTarget;
      const detected = detectPageTarget(sampleUnits.length ? sampleUnits : fallbackUnits ?? []);
      if (detected) {
        pageTarget = detected;
        sampleUnits.length = 0;
      }
      return pageTarget ?? "zh";
    }

    function wantsTranslation(extracted, unit, target) {
      const clean = extracted.proseOnly.replace(/\s+/g, " ").trim();
      if (clean.length < 2 || !LETTER.test(clean)) return false;
      const nonSpace = clean.replace(/\s/g, "");
      if (!nonSpace) return false;
      const han = clean.match(HAN)?.length ?? 0;
      const hasKana = KANA.test(clean);
      if (target === "en") {
        if (han === 0 || hasKana) return false;
      } else {
        if (!hasKana && han / nonSpace.length >= 0.3) return false;
      }
      if (unit && isCodeLanguageBadge(unit, clean)) return false;
      if (looksLikeCode(clean)) return false;
      if (extracted.text) {
        const neutral = extracted.slots.length
          ? extracted.text.replace(
              new RegExp(`${escapeRegex(extracted.tokenOpen)}\\d+${escapeRegex(extracted.tokenClose)}`, "g"),
              "slot",
            )
          : extracted.text;
        if (looksLikeCode(neutral)) return false;
      }
      return true;
    }

    function shouldRenderInline(unit) {
      const { text, container, kind, target } = unit;
      const limit = target === "en" ? 16 : 40;
      if (kind === "run") {
        return text.length < limit && !text.includes("\n") && !unit.followedByBr;
      }
      if (container.tagName === "SUMMARY") return true;
      const style = getComputedStyle(container);
      if (style.whiteSpace === "nowrap") return true;
      if ((style.display === "flex" || style.display === "inline-flex") && style.flexDirection.startsWith("row")) {
        return true;
      }
      return text.length < limit && !text.includes("\n");
    }

    function buildTranslationNode(unit, translation) {
      const node = document.createElement("font");
      node.className = MARK;
      if (shouldRenderInline(unit)) node.classList.add("mt-inline");
      node.lang = unit.target === "en" ? "en" : "zh-CN";

      if (!unit.slots.length) {
        node.textContent = translation;
        return node;
      }

      const re = new RegExp(`${escapeRegex(unit.tokenOpen)}\\s*(\\d+)\\s*${escapeRegex(unit.tokenClose)}`, "g");
      let last = 0;
      let match;
      while ((match = re.exec(translation))) {
        if (match.index > last) node.append(document.createTextNode(translation.slice(last, match.index)));
        const slot = unit.slots[Number(match[1])];
        if (!slot) {
          node.append(document.createTextNode(match[0]));
        } else if (slot.kind === "math" && slot.el?.isConnected) {
          const clone = slot.el.cloneNode(true);
          clone.removeAttribute("id");
          clone.querySelectorAll?.("[id]").forEach((x) => x.removeAttribute("id"));
          clone.setAttribute("aria-hidden", "true");
          node.append(clone);
        } else {
          const codeSpan = document.createElement("span");
          codeSpan.className = `${MARK}-code`;
          codeSpan.textContent = slot.text;
          node.append(codeSpan);
        }
        last = re.lastIndex;
      }
      if (last < translation.length) node.append(document.createTextNode(translation.slice(last)));
      return node;
    }

    function ensureStatusPill() {
      if (!showStatusPill || window !== window.top) return null;
      if (statusHost?.isConnected) return statusHost.shadowRoot;
      statusHost = document.createElement("div");
      statusHost.id = "mt-status";
      const root = statusHost.attachShadow({ mode: "open" });
      root.innerHTML = `
        <style>
          :host { all: initial; }
          button { position: fixed; right: 14px; bottom: 14px; z-index: 2147483646; display: inline-flex; align-items: center;
            gap: 6px; padding: 5px 10px; border-radius: 999px; border: 1px solid #d0d7de; background: #ffffffeb;
            color: #1f2328; font: 500 12px/1.2 system-ui, sans-serif; box-shadow: 0 2px 10px #0000001f;
            cursor: pointer; opacity: .78; transition: opacity .15s ease; backdrop-filter: blur(6px); }
          button:hover { opacity: 1; }
          button[hidden] { display: none; }
          .dot { width: 7px; height: 7px; border-radius: 50%; flex: none; background: #656d76; }
          button[data-state="loading"] .dot { background: #0969da; }
          button[data-state="on"] .dot { background: #1a7f37; }
          button[data-state="error"] .dot { background: #b42318; }
          @media (prefers-color-scheme: dark) {
            button { background: #161b22eb; color: #e6edf3; border-color: #30363d; box-shadow: 0 2px 12px #00000066; }
            button[data-state="loading"] .dot { background: #4493f8; }
            button[data-state="on"] .dot { background: #3fb950; }
            button[data-state="error"] .dot { background: #f85149; }
          }
        </style>
        <button type="button" hidden><span class="dot"></span><span class="label"></span></button>`;
      root.querySelector("button").addEventListener("click", () => {
        chrome.runtime.sendMessage({ type: "toggle-tab" }).catch(() => toggle());
      });
      document.documentElement.append(statusHost);
      return root;
    }

    function currentStatus() {
      if (!enabled) return "off";
      if (inFlight > 0 || queue.length > 0) return "loading";
      if (hadError && failedUnits.size > 0 && translatedCount === 0) return "error";
      if (translatedCount > 0) return "on";
      if (hadError && failedUnits.size > 0) return "error";
      return "idle";
    }

    function syncStatus({ showOffHint = false } = {}) {
      if (destroyed) return;
      const status = currentStatus();
      const target = pageTarget ?? "zh";
      if (reportBadge) {
        chrome.runtime.sendMessage({ type: "status", status, target }).catch(() => {});
      }
      onStatus?.({ status, target, enabled, translatedCount, error: lastError });

      if (!showStatusPill || window !== window.top) return;
      clearTimeout(statusHideTimer);
      if (status === "idle") {
        if (statusHost?.shadowRoot) statusHost.shadowRoot.querySelector("button").hidden = true;
        return;
      }
      const root = ensureStatusPill();
      if (!root) return;
      const btn = root.querySelector("button");
      const label = root.querySelector(".label");
      btn.dataset.state = status;

      if (status === "loading") {
        label.textContent = "翻译中…";
        btn.title = "正在翻译，点击切回原文（Alt+A）";
        btn.hidden = false;
      } else if (status === "on") {
        label.textContent = target === "en" ? "双语 · 译为英文" : "双语 · 译为中文";
        btn.title = "当前处于双语翻译状态，点击切回原文（Alt+A）";
        btn.hidden = false;
      } else if (status === "error") {
        label.textContent = "翻译失败";
        btn.title = "点击切回原文，修正配置后再按两次图标重试";
        btn.hidden = false;
      } else if (status === "off") {
        if (showOffHint) {
          label.textContent = "已切回原文";
          btn.title = "点击重新开启双语翻译（Alt+A）";
          btn.hidden = false;
          statusHideTimer = setTimeout(() => {
            if (!enabled) btn.hidden = true;
          }, 1800);
        } else {
          btn.hidden = true;
        }
      }
    }

    function isUnitTracked(unit) {
      const map = unit.kind === "block" ? trackedBlocks : trackedAnchors;
      const key = unit.kind === "block" ? unit.container : unit.anchor;
      const rec = map.get(key);
      if (!rec) return false;
      if (rec.state === "done" && rec.node && !rec.node.isConnected) {
        map.delete(key);
        return false;
      }
      return true;
    }

    function setUnitState(unit, state, node) {
      const map = unit.kind === "block" ? trackedBlocks : trackedAnchors;
      const key = unit.kind === "block" ? unit.container : unit.anchor;
      map.set(key, { state, node });
    }

    function observeUnit(unit) {
      const target = unit.observeTarget;
      let set = observedUnits.get(target);
      if (!set) {
        set = new Set();
        observedUnits.set(target, set);
      }
      set.add(unit);
      visibility.observe(target);
    }

    function registerUnit(unit) {
      if (isUnitTracked(unit)) return;
      setUnitState(unit, "observed");
      blockCount++;
      if (!pageTarget && sampleUnits.length < 60) sampleUnits.push(unit);
      observeUnit(unit);
    }

    function scanElement(el, knownStyle) {
      if (!(el instanceof Element)) return;
      if (isHardSkipped(el)) return;
      if (el.tagName === "HEAD") return;
      if (el.tagName === "SLOT" && el.assignedNodes?.().length > 0) return;

      const style = knownStyle ?? getComputedStyle(el);
      if (isHiddenOrIconStyle(el, style)) return;

      const shadow = getShadowRoot(el);
      if (shadow) {
        ensureShadowSetup(shadow);
        for (const child of shadow.children) scanElement(child);
      }

      if (el.matches(INLINE_CODE_SELECTOR) && isBlockBoundary(el, style)) return;
      if (isMonospaceCodeBlock(el, style)) return;

      let hasChildBlock = false;
      let hasInlineContent = false;
      const childBlocks = [];
      const segments = [];
      let currentRun = [];
      let consecutiveBr = 0;

      const flushRun = (followedByBr) => {
        if (currentRun.length) {
          segments.push({ nodes: currentRun, followedByBr });
          currentRun = [];
        }
        consecutiveBr = 0;
      };

      for (const child of el.childNodes) {
        if (child.nodeType === Node.TEXT_NODE) {
          if (child.nodeValue.trim()) {
            hasInlineContent = true;
            consecutiveBr = 0;
          }
          currentRun.push(child);
          continue;
        }
        if (child.nodeType !== Node.ELEMENT_NODE) continue;
        if (child.classList?.contains(MARK)) continue;

        if (child.tagName === "BR") {
          consecutiveBr++;
          if (consecutiveBr >= 2) {
            flushRun(true);
          } else {
            currentRun.push(child);
          }
          continue;
        }

        if (isHardSkipped(child)) {
          const cStyle = getComputedStyle(child);
          if (cStyle.display !== "inline" && cStyle.display !== "none" && cStyle.display !== "contents") {
            hasChildBlock = true;
            flushRun(false);
          }
          continue;
        }

        const cStyle = getComputedStyle(child);
        if (isHiddenOrIconStyle(child, cStyle)) continue;

        if (isBlockBoundary(child, cStyle)) {
          hasChildBlock = true;
          flushRun(false);
          childBlocks.push({ el: child, style: cStyle });
        } else {
          const childShadow = getShadowRoot(child);
          if (childShadow) {
            ensureShadowSetup(childShadow);
            for (const sc of childShadow.children) scanElement(sc);
          }
          if (child.textContent.trim() || child.matches(INLINE_MATH_SELECTOR)) {
            hasInlineContent = true;
            consecutiveBr = 0;
          }
          currentRun.push(child);
        }
      }
      flushRun(false);

      if (
        !hasChildBlock &&
        segments.length <= 1 &&
        style.display !== "contents" &&
        !STRUCTURAL_CONTAINER_TAGS.has(el.tagName)
      ) {
        if (hasInlineContent) {
          registerUnit({
            kind: "block",
            container: el,
            nodes: [...el.childNodes],
            observeTarget: el,
          });
        }
        return;
      }

      const containerTarget = style.display === "contents" ? el.parentElement ?? rootEl : el;
      for (const seg of segments) {
        const runNodes = seg.nodes;
        let end = runNodes.length - 1;
        while (
          end >= 0 &&
          ((runNodes[end].nodeType === Node.TEXT_NODE && !runNodes[end].nodeValue.trim()) ||
            runNodes[end].nodeName === "BR")
        ) {
          end--;
        }
        let start = 0;
        while (
          start <= end &&
          ((runNodes[start].nodeType === Node.TEXT_NODE && !runNodes[start].nodeValue.trim()) ||
            runNodes[start].nodeName === "BR")
        ) {
          start++;
        }
        if (start > end) continue;
        const trimmed = runNodes.slice(start, end + 1);
        const hasAnyText = trimmed.some(
          (n) => (n.nodeType === Node.TEXT_NODE && n.nodeValue.trim()) || (n.nodeType === Node.ELEMENT_NODE && n.textContent.trim()),
        );
        if (!hasAnyText) continue;

        const anchor = trimmed[trimmed.length - 1];
        const elemInRun = trimmed.find((n) => n.nodeType === Node.ELEMENT_NODE && n.nodeName !== "BR");
        const observeTarget = elemInRun && getComputedStyle(elemInRun).display !== "contents" ? elemInRun : containerTarget;
        registerUnit({
          kind: "run",
          container: el,
          nodes: trimmed,
          anchor,
          followedByBr: seg.followedByBr,
          observeTarget,
        });
      }

      for (const { el: child, style: cStyle } of childBlocks) scanElement(child, cStyle);
    }

    function scan(targetRoot) {
      if (destroyed || !targetRoot) return;
      if (targetRoot instanceof ShadowRoot) {
        ensureShadowSetup(targetRoot);
        for (const child of targetRoot.children) scanElement(child);
      } else if (targetRoot instanceof Element) {
        scanElement(targetRoot);
      }
      if (!pageTarget && sampleUnits.length > 0) ensurePageTarget();
    }

    const visibility = new IntersectionObserver(
      (entries) => {
        if (destroyed || !enabled) return;
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          visibility.unobserve(entry.target);
          const units = observedUnits.get(entry.target);
          if (!units) continue;
          observedUnits.delete(entry.target);

          const target = ensurePageTarget(units);
          for (const unit of units) {
            if (!unit.container.isConnected) continue;
            if (unit.kind === "run" && !unit.anchor.isConnected) continue;
            const extracted = extractFromNodes(unit.kind === "block" ? unit.container.childNodes : unit.nodes);
            if (!wantsTranslation(extracted, unit, target)) continue;
            unit.text = extracted.text;
            unit.target = target;
            unit.slots = extracted.slots;
            unit.tokenOpen = extracted.tokenOpen;
            unit.tokenClose = extracted.tokenClose;
            setUnitState(unit, "queued");
            queue.push(unit);
          }
        }
        if (queue.length) {
          syncStatus();
          clearTimeout(flushTimer);
          flushTimer = setTimeout(flush, 150);
        }
      },
      { root: scrollRoot, rootMargin: "600px 0px" },
    );

    function insert(unit, translation) {
      if (destroyed || !unit.container.isConnected) return;
      if (unit.kind === "run" && !unit.anchor.isConnected) return;
      const trimmed = typeof translation === "string" ? translation.trim() : "";
      if (!trimmed || trimmed.toLowerCase() === unit.text.trim().toLowerCase()) {
        setUnitState(unit, "done");
        return;
      }
      const node = buildTranslationNode(unit, trimmed);
      if (unit.kind === "block") {
        if (unit.container.querySelector(`:scope > .${MARK}`)) return;
        unit.container.append(node);
      } else {
        if (unit.anchor.nextSibling instanceof Element && unit.anchor.nextSibling.classList.contains(MARK)) return;
        unit.anchor.after(node);
      }
      translatedCount++;
      setUnitState(unit, "done", node);
    }

    async function send(batch) {
      if (destroyed) return;
      inFlight++;
      syncStatus();
      const target = batch[0]?.target ?? pageTarget ?? "zh";
      let response;
      try {
        response = await chrome.runtime.sendMessage({ type: "translate", texts: batch.map((item) => item.text), target });
      } catch (error) {
        response = { ok: false, error: String(error?.message ?? error) };
      } finally {
        inFlight--;
      }
      if (destroyed) return;
      if (response?.ok) {
        hadError = false;
        batch.forEach((item, i) => insert(item, response.translations[i]));
        syncStatus();
        return;
      }
      hadError = true;
      batch.forEach((item) => {
        setUnitState(item, "failed");
        failedUnits.add(item);
      });
      const message = `翻译失败：${response?.error ?? "未知错误"}（修正后再按两次图标重试）`;
      if (message !== lastError && showStatusPill) toast(message);
      lastError = message;
      syncStatus();
    }

    function flush() {
      if (destroyed) return;
      while (queue.length) {
        const batch = [];
        let chars = 0;
        while (
          queue.length &&
          batch.length < MAX_BATCH_ITEMS &&
          (batch.length === 0 || chars + queue[0].text.length <= MAX_BATCH_CHARS)
        ) {
          const item = queue.shift();
          chars += item.text.length;
          batch.push(item);
        }
        send(batch);
      }
    }

    function scheduleScan(target) {
      if (destroyed || !target || !target.isConnected) return;
      if (target instanceof Element && target.classList.contains(MARK)) return;
      dirtyRoots.add(target);
      clearTimeout(rescanTimer);
      rescanTimer = setTimeout(() => {
        const roots = [...dirtyRoots];
        dirtyRoots.clear();
        for (const r of roots) {
          if (!r.isConnected) continue;
          if (roots.some((other) => other !== r && other.isConnected && other.contains(r))) continue;
          scan(r);
        }
      }, 350);
    }

    const mutations = new MutationObserver((records) => {
      if (destroyed || !enabled) return;
      for (const r of records) {
        if (r.type === "characterData") {
          const parent = r.target.parentElement;
          if (
            !parent ||
            parent.isContentEditable ||
            isHardSkipped(parent) ||
            parent.closest(`.${MARK}, #mt-toast, #mt-selection, #mt-status, #mt-gdocs-drawer`)
          ) {
            continue;
          }
          const block = parent.closest("p,h1,h2,h3,h4,h5,h6,li,td,th,dd,dt,blockquote,figcaption,summary,div,article,section") ?? parent;
          const rec = trackedBlocks.get(block);
          if (rec?.node) {
            rec.node.remove();
            trackedBlocks.delete(block);
          }
          scheduleScan(block);
          continue;
        }
        for (const n of r.addedNodes) {
          if (n instanceof Element) {
            if (n.classList.contains(MARK) || n.id === "mt-toast" || n.id === "mt-selection" || n.id === "mt-status" || n.id === "mt-gdocs-drawer") {
              continue;
            }
            const style = getComputedStyle(n);
            scheduleScan(style.display === "inline" ? r.target : n);
          } else if (n.nodeType === Node.TEXT_NODE && n.nodeValue.trim()) {
            if (r.target instanceof Element && !r.target.classList.contains(MARK)) scheduleScan(r.target);
          }
        }
      }
    });

    function setEnabled(next, { showOffHint = true } = {}) {
      if (destroyed) return;
      enabled = Boolean(next);
      toggleClassTarget?.classList.toggle("mt-off", !enabled);
      if (!enabled) {
        syncStatus({ showOffHint });
        return;
      }
      lastError = "";
      hadError = false;
      for (const unit of failedUnits) {
        if (unit.container.isConnected) observeUnit(unit);
      }
      failedUnits.clear();
      if (rootEl) scan(rootEl);
      syncStatus();
    }

    function toggle() {
      setEnabled(!enabled, { showOffHint: true });
    }

    function destroy() {
      destroyed = true;
      clearTimeout(flushTimer);
      clearTimeout(rescanTimer);
      clearTimeout(statusHideTimer);
      visibility.disconnect();
      mutations.disconnect();
      queue.length = 0;
      failedUnits.clear();
      dirtyRoots.clear();
      statusHost?.remove();
    }

    if (shadowRoot) ensureShadowSetup(shadowRoot);
    if (rootEl) scan(rootEl);
    syncStatus();
    if (observeRoot) mutations.observe(observeRoot, { childList: true, subtree: true, characterData: true });

    return {
      toggle,
      setEnabled,
      destroy,
      getBlockCount: () => blockCount,
      getState: () => ({ enabled, status: currentStatus(), target: pageTarget ?? "zh", translatedCount }),
    };
  }

  window.__minimalTranslateEngine = { mount: mountEngine, toast, SHARED_CSS };

  // Google Docs editor pages are driven by gdocs.js (in-page bilingual drawer), not document.body scanning.
  if (isGoogleDocsEditor) return;

  const session = mountEngine(document.body);
  window.__minimalTranslate = { toggle: session.toggle };

  // Say why nothing is translated instead of failing silently (top frame only). activeTab reaches
  // frames that share the page's origin; a viewer may embed the content from another origin or in a
  // sandboxed frame (opaque origin). Both are frames whose document this script cannot see.
  function explainMissingText() {
    const frames = [...document.querySelectorAll("iframe, frame")].filter((frame) => {
      const { width, height } = frame.getBoundingClientRect();
      return width * height >= (innerWidth * innerHeight) / 4;
    });
    for (const frame of frames) {
      let url;
      try {
        url = new URL(frame.src);
      } catch {
        continue;
      }
      if (frame.contentDocument || !/^https?:$/.test(url.protocol)) continue;
      toast(`页面的主要内容在一个嵌入框架里（${url.host}），扩展无法直接翻译它。`, { info: true, link: url.href });
      return;
    }
    if (session.getBlockCount() === 0 && frames.length === 0) {
      toast("这个页面上没有找到可翻译的文字（可能是画在 canvas 上的）。", { info: true });
    }
  }

  if (window === window.top) setTimeout(explainMissingText, 1500);
})();
