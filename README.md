# Minimal Bilingual Translate

[简体中文](README.zh-CN.md)

A minimal, zero-dependency, no-build Chrome MV3 extension (~45 KB zipped) that translates web pages and selections bilingually using **your own OpenAI-compatible LLM API**.

No accounts, no analytics, no remote config, no cloud sync, and no background content scripts. Network traffic goes strictly to the API endpoint you configure.

| Page translation | Selection translation |
|---|---|
| ![Page translation](docs/screenshot-page.png) | ![Selection translation](docs/screenshot-selection.png) |

<sub>Captured from the offline end-to-end test suite using placeholder output from the local mock API.</sub>

## Features

- **Automatic bidirectional inline translation (`zh ↔ en`)**: keeps original text intact and inserts the translation right below (or inline for short headings/items). Foreign pages (English, Japanese, etc.) translate into Simplified Chinese; predominantly Chinese pages automatically translate into English.
- **Strict code & math protection**: skips code blocks, editors, syntax highlighters, monospace code divs, display equations, and plain-text code/CLI/JSON/URLs/paths, while preserving inline `<code>`, `<kbd>`, monospace spans, and inline math verbatim inside translated prose via placeholders.
- **Broad modern web compatibility**: recursively handles light DOM, **open & closed Shadow DOM** (Web Components, Reddit, YouTube, GitHub), mixed-content containers (e.g. list items with nested lists, forum comments), `<br><br>` paragraphs, drop caps, tables, `<details>/<summary>`, `display: contents`, flex/grid cards, same-origin iframes, Japanese (Kanji + Kana), and in-place SPA updates.
- **Google Docs in-page bilingual sidebar**: opens a resizable Shadow DOM reader beside the Docs canvas editor without leaving the document—fetches same-origin `/export?format=html` (with automatic fallback to `/mobilebasic`), sanitizes HTML/CSS, provides an `h1–h4` outline jump menu, refresh for latest edits, original/bilingual toggle, and `Alt+S` selection translation.
- **Clear per-tab status indicators**: toolbar badge + hover tooltip (`…` translating, `译` → Chinese, `EN` → English, `!` error, empty = original) plus a compact clickable bottom-right pill on the page (auto-hides when switched back to original).
- **Selection translation (`Alt+S` / right-click)**: renders an isolated Shadow DOM bubble next to the selection (including inside same-origin iframes and the Google Docs sidebar) with direction indicator and one-click copy.

## Install & Upgrade

Not published on the Chrome Web Store; load as an unpacked extension in Chrome or any Chromium browser (version 116+):

1. Obtain the code:
   - Clone this repository, or
   - Download `minimal-bilingual-translate-<version>.zip` from [Releases](../../releases) and unzip it into a **permanent folder** (Chrome loads the extension from this folder on every startup).
2. Open `chrome://extensions` and enable **Developer mode** (top right).
3. Click **Load unpacked** and select the **`extension`** directory (the folder containing `manifest.json`).
4. Optional: pin the extension icon to the toolbar.

**Upgrading:** overwrite the files in the same `extension` folder and click **Reload** in `chrome://extensions`. Settings and API key are preserved because Chrome derives the unpacked extension ID from its folder path.

## Configure

Clicking the icon for the first time opens the settings page (also reachable via right-click → **Options**). Only two sections exist: **LLM Provider** and **API Key**.

| Field | Description |
|---|---|
| 服务商 (Provider) | Choose a preset or `自定义` (Custom) |
| API 地址 (API URL) | OpenAI-compatible base URL (up to `/v1` or provider root; `/chat/completions` is appended automatically, or paste the full `/chat/completions` URL) |
| 模型 (Model) | Model identifier provided by your API |
| API Key | Stored locally in `chrome.storage.local` only; leave empty for keyless local servers |

### Presets

| Preset | API URL | Default model |
|---|---|---|
| DeepSeek | `https://api.deepseek.com` | `deepseek-flash` |
| OpenAI | `https://api.openai.com/v1` | `gpt-4o-mini` |
| OpenRouter | `https://openrouter.ai/api/v1` | *(enter model)* |
| Ollama (local) | `http://localhost:11434/v1` | *(enter model)* |

Any endpoint implementing `POST /chat/completions` (vLLM, llama.cpp server, LM Studio, SGLang, OpenAI-compatible gateways) works via **Custom**.

Click **保存 (Save)** (or press `Ctrl/Cmd+Enter`). Chrome requests host permission for **your API's origin only**—choose **Allow**, then click **测试连接 (Test connection)** to verify.

### Provider Notes

- **DeepSeek**: V4 models enable thinking by default; requests to `api.deepseek.com` include `"thinking": {"type": "disabled"}` to avoid unnecessary latency and output tokens. Other hosts never receive this field.
- **Ollama**: start Ollama with `OLLAMA_ORIGINS=chrome-extension://*` so Chrome extension requests are allowed.
- **Reasoning models**: `<think>…</think>` blocks and Markdown code fences are stripped before parsing.

## Usage

| Action | Shortcut / Trigger |
|---|---|
| Translate current page / toggle Google Docs sidebar | Click toolbar icon or press **Alt+A** |
| Switch between bilingual and original | Click icon / **Alt+A** again, or click the bottom-right status pill |
| Translate selected text | Right-click → **翻译选中文字**, or press **Alt+S** |
| Dismiss selection bubble | **Esc**, click outside, or click **关闭** |

> Customize shortcuts at `chrome://extensions/shortcuts`. Chrome does not allow extensions on `chrome://` pages or the Chrome Web Store.

### Status Indicators

| State | Toolbar badge | On-page pill | Meaning |
|---|---|---|---|
| Translating | `…` (blue) | `翻译中…` | Requests in flight |
| Bilingual → Chinese | `译` (green) | `双语 · 译为中文` | Active on foreign pages |
| Bilingual → English | `EN` (green) | `双语 · 译为英文` | Active on Chinese pages |
| Error | `!` (red) | `翻译失败` | API/network failure; fix settings and click icon twice to retry |
| Original | *(empty)* | `已切回原文` *(auto-hides)* | Translations hidden; original page clean |

### Code & Math Protection

| Handled as | Targets |
|---|---|
| **Skipped completely** | `<pre>`, block `<code>`, syntax highlighters (`.hljs`, `.prism-code`, `.shiki`, `.mw-highlight`, `.codehilite`, `.sourceCode`), editors (`CodeMirror`, `Monaco`, `Ace`), GitHub/Diff/Notion/Slack/Sphinx code views, monospace preformatted blocks, code language badges, display math (`.katex-display`, `mjx-container[display='true']`, `.ltx_equation`), plain-text CLI/JSON/URLs/file paths/identifiers/code snippets, icon fonts, hidden/`sr-only` text, form inputs, `contenteditable`, `[translate="no"]`, `.notranslate` |
| **Preserved verbatim inline** | `<code>`, `<kbd>`, `<samp>`, `<var>`, `<tt>`, inline monospace spans, inline math (`.katex`, `MathJax`, `<math>`, `.mwe-math-element`) — replaced with collision-safe placeholders before calling the LLM and restored inside the translation; blocks containing only code are skipped |

### Frames & Google Docs

- **Frames**: same-origin iframes are translated automatically. Chrome restricts `activeTab` from entering cross-origin or sandboxed iframes; if one holds ≥ 25% of the viewport, a toast offers a direct link to open it in a new tab and translate there.
- **Google Docs**: clicking the icon on a Docs editor tab opens a resizable right-hand bilingual sidebar without navigating away. It fetches `/export?format=html` (same-origin with cookies) and falls back to `/mobilebasic` if Workspace policy blocks export. Includes HTML/CSS sanitization, `h1–h4` outline navigation, original/bilingual toggle, refresh (reusing cache for unchanged paragraphs), wide-view toggle, a new-tab `/mobilebasic` link, and `Alt+S` selection translation. Google Sheets and Slides are not supported.

## Privacy & Permissions

| Permission | Scope & Purpose |
|---|---|
| `activeTab` + `scripting` | Injects scripts strictly on user action in the active tab only |
| `storage` | Saves provider settings and API key locally in `chrome.storage.local` |
| `contextMenus` | Registers the "翻译选中文字" context menu item |
| Optional host permission | Requested solely for the origin of your configured API URL |

- Your API key is sent only as `Authorization: Bearer <key>` to your configured endpoint.
- Visible text slated for translation is sent to that endpoint; choose a provider you trust with the pages you translate.

## Architecture

```text
extension/
├── manifest.json   MV3 manifest (zero permanent host permissions)
├── background.js   service worker: on-demand injection, single-flight LRU cache, concurrency cap (4), badge state
├── content.js      DOM & Shadow DOM segmentation engine, code/math protection, zh<->en detection, lazy batching
├── gdocs.js        Google Docs in-page bilingual sidebar (/export?format=html + /mobilebasic fallback & sanitizer)
├── selection.js    isolated Shadow DOM selection bubble with clipboard fallback
├── options.html/js minimal settings UI
└── icons/          PNG toolbar icons
```

- **Lazy batching**: an `IntersectionObserver` (`600px` preload margin) queues units up to 16 items / 3,000 chars per JSON-array request, falling back to single-item calls if a model breaks the JSON contract.
- **Caching & deduplication**: up to 3,000 translations cached in LRU order (keyed by API URL, model, target language, and text) with single-flight deduplication for concurrent identical texts.
- **Safe DOM insertion**: translations are written via `textContent` into `<font class="mt-tr">` (never parsed as HTML). Google Docs fetched HTML is sanitized with `DOMParser` before mounting inside Shadow DOM.

## Development & Testing

No build step: edit files under `extension/` and click **Reload** in `chrome://extensions`.

### Offline End-to-End Tests

`test/run.sh` runs **56 offline end-to-end checks** in headless Chrome via CDP against a local mock OpenAI API (`test/mock_openai.py`), local static site (`test/serve_site.py`), and local HTTPS Google Docs stand-in (`test/mock_docs.py`), asserting that **zero requests leave localhost** and **zero code/inline-code/icon/`sr-only` strings leak to the LLM**.

Requirements: Python 3, Node.js 22+, OpenSSL, and **Chrome for Testing or Chromium** (branded Google Chrome 137+ disables `--load-extension`).

```bash
test/run.sh /path/to/chrome-for-testing

# Override default local ports (18080 / 18081 / 18443) if already occupied:
MOCK_PORT=28080 SITE_PORT=28081 DOCS_PORT=28443 test/run.sh /path/to/chrome-for-testing
```

### Packaging & Icons

```bash
scripts/package.sh                                         # -> dist/minimal-bilingual-translate-<version>.zip + .sha256
python3 tools/make_icons.py extension/icons [font.ttc]     # re-render PNG icons (requires Pillow + Noto Sans CJK)
```

## Limitations

- UI labels are in Chinese; translation directions are fixed to foreign → Simplified Chinese and Chinese → English.
- Cross-origin and sandboxed iframes cannot be injected directly under `activeTab` (a toast links to open them in a new tab).
- Google Sheets, Google Slides, PDF viewers, and pure-canvas web apps are not supported.
- Translation quality and latency depend on the model you configure.

## License

[MIT + No Capture License (MITNC-1.1)](LICENSE), SPDX identifier `LicenseRef-MITNC-1.1`.
This is a source-available license with exclusions; see [LICENSE](LICENSE) and the [upstream license](https://github.com/the-shop/mitnc/blob/v1.1/LICENSE) for full terms.
