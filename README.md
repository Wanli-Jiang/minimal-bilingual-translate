# Minimal Bilingual Translate

[简体中文](README.zh-CN.md)

A small Chrome extension (about 40 KB, no build step, no dependencies) that uses **your own OpenAI-compatible LLM API** to:

- **Translate a web page bilingually**: each paragraph keeps its original text, with the translation shown under it (foreign pages → Simplified Chinese; predominantly Chinese pages → English). Click again to switch back to the original.
- **Translate a selection**: select text, then right-click → "翻译选中文字" or press **Alt+S**. The translation is shown in a small bubble next to the selection. Foreign text is translated into Simplified Chinese; Chinese text is translated into English.

It has only two settings: **LLM provider** (API URL + model) and **API key**. There are no accounts, analytics, remote configuration or cloud sync. The only network requests it makes go to the API URL you configure.

> The user interface is in Chinese. Both page and selection translation automatically detect direction (foreign → Simplified Chinese, Chinese → English).

| Page translation | Selection translation |
|---|---|
| ![Page translation](docs/screenshot-page.png) | ![Selection translation](docs/screenshot-selection.png) |

<sub>These screenshots come from the offline test suite. The "translations" are placeholders returned by the mock API.</sub>

## Install

The extension is not published in the Chrome Web Store. Load it as an unpacked extension (Chrome or another Chromium-based browser, version 116 or later):

1. Get the code. Either:
   - clone this repository, or
   - download `minimal-bilingual-translate-<version>.zip` from Releases and unzip it.

   Keep the folder in a **permanent location**. Chrome loads the extension from that folder every time it starts.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and select the **`extension`** folder (the one that contains `manifest.json`).
4. Optional: pin the icon to the toolbar (puzzle icon → pin).

**Upgrading:** replace the files in the same `extension` folder, then click **Reload** on the extension's card in `chrome://extensions`. Your settings and key are kept, because an unpacked extension's ID is derived from its folder path.

## Configure

The first time you click the icon, the settings page opens. You can also open it later: right-click the icon → **Options**.

| Field | What to enter |
|---|---|
| 服务商 (Provider) | A preset, or 自定义 (Custom) |
| API 地址 (API URL) | An OpenAI-compatible base URL, up to `/v1` or the provider's root URL. `/chat/completions` is appended automatically. A full URL ending in `/chat/completions` also works. |
| 模型 (Model) | The model name, as given by your provider |
| API Key | Your key. It can be left empty for local servers that need no key. |

Presets:

| Preset | API URL | Default model |
|---|---|---|
| DeepSeek | `https://api.deepseek.com` | `deepseek-flash` |
| OpenAI | `https://api.openai.com/v1` | `gpt-4o-mini` |
| OpenRouter | `https://openrouter.ai/api/v1` | (fill in) |
| Ollama (local) | `http://localhost:11434/v1` | (fill in) |

Any other endpoint that implements `POST /chat/completions` (vLLM, llama.cpp server, LM Studio, other providers) works through **Custom**.

Click **保存 (Save)**. Chrome then asks for permission to access **the host of your API URL only**; choose **Allow**. Click **测试连接 (Test connection)**: a success message and a Chinese sentence mean everything works.

Provider notes:

- **DeepSeek:** thinking mode is on by default for DeepSeek's V4 models. The extension turns it off for `api.deepseek.com` (`"thinking": {"type": "disabled"}`), because translation does not need it and it adds latency and output tokens. Other providers do not get this field.
- **Ollama:** Ollama rejects requests from extension origins unless it is started with `OLLAMA_ORIGINS=chrome-extension://*`.
- **Reasoning models:** `<think>…</think>` blocks and Markdown code fences in the reply are stripped before parsing.

## Use

| Action | How |
|---|---|
| Translate the page | Click the toolbar icon, or press **Alt+A** |
| Hide / show the translations | Click the icon again (or Alt+A) |
| Translate selected text | Right-click → 翻译选中文字, or press **Alt+S** |
| Close the bubble | 关闭 button, **Esc**, or click outside it. 复制 copies the translation. |

- Paragraphs are translated as they come near the viewport. Content the page adds later is also translated.
- **Status indicator:** the toolbar icon badge shows the current tab's state (`…` translating, `译` active bilingual → Chinese, `EN` active bilingual → English, `!` error, empty for original) with a matching hover tooltip. A subtle bottom-right status pill on the page mirrors the active state and can be clicked to toggle between bilingual and original views (auto-hiding after switching back to original).
- **Frames:** text in frames from the page's own origin is translated too. Chrome does not let the extension into frames from another origin or into sandboxed frames, which file viewers often use to show a document. When such a frame holds the page's main content, a message offers to open it in a new tab; click the icon there.
- **Google Docs:** the editor draws its text on a canvas, so clicking the icon opens a resizable bilingual sidebar right beside the editor (without leaving the page). It fetches the document's same-origin HTML export (`/export?format=html`, preserving headings, tables, lists, and monospace code styles) and automatically falls back to `/mobilebasic` if export is disabled by organization policy. The sidebar includes an outline jump menu, original/bilingual toggle, refresh button to pull latest edits, width toggle, a new-tab `/mobilebasic` link, and full `Alt+S` selection translation. Click the toolbar icon (or `Alt+A`) again to collapse/reopen the sidebar. Sheets and Slides are not supported.
- If a page has no text that can be translated (for example, everything is drawn on a canvas), a message says so.
- Code blocks (semantic `<pre>`/`<code>`, syntax highlighters like Highlight.js/Prism/Shiki, editors like CodeMirror/Monaco/Ace, GitHub/Notion/Slack code blocks, monospace preformatted blocks, and plain-text CLI/JSON/URL/identifier/code snippets), display math, icon fonts, hidden/screen-reader-only text, form fields, editable areas, paragraphs that are already Chinese, and elements marked `translate="no"` or `.notranslate` are skipped. Inline `<code>`, `<kbd>`, `<samp>`, `<var>`, monospace code spans, and inline math inside prose are kept verbatim via placeholders rather than translated.
- Common page structures are handled out of the box: Shadow DOM (open and closed, such as Web Components / Reddit / YouTube), mixed-content containers (such as list items with nested lists), `<br><br>`-separated paragraphs, drop-cap paragraphs, tables, `<details>/<summary>`, `display: contents`, flex/grid layouts, Japanese text (Kanji + Kana), and SPA in-place text updates.
- If a request fails, a red message appears at the top right (for example, `HTTP 401` means the key was rejected). After fixing the settings, click the icon twice to retry.
- **Shortcuts:** change them at `chrome://extensions/shortcuts`. If Alt+S does nothing after an upgrade, assign it there; Chrome does not always assign shortcuts that a new version adds. If another extension also uses Alt+A, give one of them a different key.
- Chrome does not allow extensions to run on `chrome://` pages or the Chrome Web Store.

## Privacy and permissions

| Permission | Why |
|---|---|
| `activeTab` + `scripting` | Inject the translator only into the tab where you click the icon, use the context menu or press a shortcut. Nothing runs on other pages. |
| `storage` | Store the settings and key in `chrome.storage.local` (not synced to your Google account) |
| `contextMenus` | The "翻译选中文字" menu item |
| Optional host permission | Requested for your API's host only, when you save or test the settings |

- The key is sent only as `Authorization: Bearer <key>` to the API URL you configured.
- The extension sends the page text it translates to that API. Choose a provider you trust with that content.
- The extension has no content scripts that run automatically, and requests no access to all websites.

## How it works

```
extension/
├── manifest.json   MV3 manifest
├── background.js   service worker: injects scripts on demand; the only API fetch(); cache, concurrency limit, and per-tab badge state
├── content.js      page translation engine: segments light & Shadow DOM, skips/protects code, translates lazily in batches
├── gdocs.js        Google Docs in-page bilingual sidebar (same-origin HTML export with /mobilebasic fallback & HTML sanitizer)
├── selection.js    selection bubble (Shadow DOM)
├── options.html/js settings page
└── icons/
```

- `background.js` injects `content.js` into every frame of the tab that the extension may access. For a Google Docs editor URL it injects `content.js` and `gdocs.js` into the top frame to open the in-page bilingual sidebar without leaving the editor.
- `content.js` recursively segments light DOM and Shadow DOM into leaf blocks and mixed-content / `<br><br>` inline runs, protects inline code and math with placeholders, skips code blocks and non-prose code snippets, and queues units as an `IntersectionObserver` sees them approach the viewport. Batches hold up to 16 units / 3000 characters. A `MutationObserver` picks up added nodes and in-place SPA text updates. Translations are inserted with `textContent` (never parsed as HTML) into `<font class="mt-tr">` elements. Toggling switches a class/CSS custom property on `<html>` (which propagates through Shadow DOM).
- `background.js` sends each batch as a JSON array in the user message and asks the model for a JSON array of the same length. If the reply does not follow that format, each string is retried on its own. At most 4 requests run at a time, and up to 3000 translations are cached in memory, keyed by API URL, model, target language and text.
- The service worker accepts translation requests only from the extension's own scripts. Only the settings page can test a configuration that has not been saved yet; scripts running in web pages always use the saved one.

## Development

There is no build step: edit the files under `extension/` and click **Reload** in `chrome://extensions`.

### Tests

`test/run.sh` runs an offline end-to-end test in headless Chrome. It starts a mock OpenAI-compatible API (`test/mock_openai.py`), a static test site (`test/serve_site.py` serving `test/site/`) and an HTTPS stand-in for Google Docs (`test/mock_docs.py`; the test maps `docs.google.com` to it), then drives the browser through the Chrome DevTools Protocol. Its checks include page translation and toggling, lazy translation, selection translation, frames (same-origin, cross-origin and sandboxed), the Google Docs redirect, the fallback to per-string requests, error display, the settings page, provider-specific request fields, and that **no request leaves the machine**. The frame, Google Docs and canvas checks click the extension icon for real (`Extensions.triggerAction`), so they rely on `activeTab` alone, as in normal use.

Requirements: Python 3, Node.js 22 or later (for the built-in `WebSocket`), OpenSSL (for a throwaway certificate) and **Chrome for Testing or Chromium**. Branded Google Chrome 137 and later ignores `--load-extension`, so it cannot be used here.

```bash
# for example, with Chrome for Testing installed by Playwright:
test/run.sh ~/.cache/ms-playwright/chromium-*/chrome-linux64/chrome
```

Results and screenshots are written to `test/out/`. The script exits with 0 when all checks pass. Ports 18080, 18081 and 18443 on 127.0.0.1 must be free. The test launches Chrome with `--no-sandbox` so that it also works in containers. The tests use a mock API only; they do not test any real provider.

### Packaging

```bash
scripts/package.sh   # -> dist/minimal-bilingual-translate-<version>.zip and .sha256
```

### Icons

`tools/make_icons.py` renders `extension/icons/*.png` with Pillow and Noto Sans CJK: `python3 tools/make_icons.py extension/icons [font.ttc]`.

## Limitations

- The UI is Chinese only. Translation targets Simplified Chinese for foreign text and English for Chinese text.
- Page translation does not reach frames from other origins or sandboxed frames (it offers to open them in a new tab).
- Google Docs is translated in an in-page bilingual sidebar fed by `/export?format=html` (with `/mobilebasic` fallback); Google Sheets and Slides are not supported.
- Translation quality and speed depend on the model you choose.

## License

[MIT + No Capture License (MITNC-1.1)](LICENSE), SPDX identifier
`LicenseRef-MITNC-1.1`. This is a source-available license with exclusions; see
[the upstream license](https://github.com/the-shop/mitnc/blob/v1.1/LICENSE)
for its terms.
