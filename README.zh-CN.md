# 双语网页翻译（极简）

[English](README.md)

一个极简、零依赖、无需构建的 Chrome MV3 扩展（打包约 45 KB），使用**你自己的 OpenAI 兼容大模型接口**实现网页与划词双语翻译。

没有账号、没有统计、没有远程配置或云同步，也没有常驻后台的内容脚本；所有网络请求只会发往你配置的 API 地址。

| 网页翻译 | 划词翻译 |
|---|---|
| ![网页翻译](docs/screenshot-page.png) | ![划词翻译](docs/screenshot-selection.png) |

<sub>截图来自离线端到端测试，“译文”为本机模拟接口返回的占位文本。</sub>

## 核心特性

- **整页自动双向 inline 翻译（中 ↔ 英）**：保留原文并在下方（短标题/列表项同行）插入译文。外文网页（英文、日文等）译为简体中文；中文为主的网页自动译为英文。
- **严格不翻译代码与公式**：跳过各类代码块、语法高亮器、网页编辑器、等宽预格式化块、独立公式及无标签的纯文本代码/命令行/JSON/URL/路径；正文中的行内 `<code>`、`<kbd>`、等宽代码片段与行内公式通过占位符原样保留，不交给模型翻译。
- **兼容绝大多数常见网页**：递归支持普通 DOM、**开放与封闭 Shadow DOM**（Web Components / Reddit / YouTube / GitHub）、混合内容容器（如带嵌套列表的 `<li>`、论坛评论）、`<br><br>` 分段、首字下沉、表格、`<details>/<summary>`、`display: contents`、flex/grid 卡片、同源 iframe、日文（汉字 + 假名）以及 SPA 原地文本更新。
- **Google Docs 同页双语侧栏**：点击图标不离开编辑页，直接在右侧打开可拖宽的 Shadow DOM 双语侧栏——优先同源拉取 `/export?format=html`（导出受限时自动降级 `/mobilebasic`），内置 HTML/CSS 清洗、`h1–h4` 目录跳转、双语/原文切换、刷新同步最新编辑，并支持侧栏内 `Alt+S` 划词翻译。
- **清晰的标签页状态提示**：工具栏图标角标 + 悬停提示（`…` 翻译中、`译` 译为中文、`EN` 译为英文、`!` 失败、空为原文），叠加页面右下角可点击切换的轻量胶囊（切回原文后自动隐藏）。
- **划词翻译（`Alt+S` / 右键菜单）**：在选区旁弹出独立 Shadow DOM 小窗（支持同源 iframe 与 Google Docs 侧栏内选区），显示翻译方向并支持一键复制。

## 安装与升级

本扩展未上架 Chrome 网上应用店，请以“已解压的扩展程序”加载（Chrome 或其他 Chromium 内核浏览器，116 及以上版本）：

1. 获取代码：
   - 克隆本仓库，或
   - 从 [Releases](../../releases) 下载 `minimal-bilingual-translate-<版本>.zip` 并解压到**固定目录**（Chrome 每次启动都会从该目录加载扩展，请勿删除或移动）。
2. 打开 `chrome://extensions`，启用右上角 **开发者模式**。
3. 点击 **加载已解压的扩展程序**，选择包含 `manifest.json` 的 **`extension`** 目录。
4. 可选：将扩展图标固定到工具栏。

**升级**：用新版文件覆盖原 `extension` 目录，在 `chrome://extensions` 点击 **重新加载** 即可。未打包扩展的 ID 由目录路径决定，原有配置和 API Key 会自动保留。

## 配置

首次点击图标会自动打开设置页（也可随时右键图标 → **选项**）。全部配置仅两项：**LLM Provider** 与 **API Key**。

| 字段 | 说明 |
|---|---|
| 服务商 | 选择预设，或选「自定义」 |
| API 地址 | OpenAI 兼容地址（填到 `/v1` 或根地址会自动补全 `/chat/completions`，也可直接填完整地址） |
| 模型 | 服务商提供的模型名称 |
| API Key | 仅保存在本机 `chrome.storage.local`；无需鉴权的本地服务可留空 |

### 内置预设

| 预设 | API 地址 | 默认模型 |
|---|---|---|
| DeepSeek | `https://api.deepseek.com` | `deepseek-flash` |
| OpenAI | `https://api.openai.com/v1` | `gpt-4o-mini` |
| OpenRouter | `https://openrouter.ai/api/v1` | *（手动填写）* |
| Ollama（本机） | `http://localhost:11434/v1` | *（手动填写）* |

任何实现了 `POST /chat/completions` 的服务（vLLM、llama.cpp server、LM Studio、SGLang 等）均可通过「自定义」接入。

点击 **保存**（或按 `Ctrl/Cmd+Enter`）时，Chrome 会弹窗仅请求**该 API 域名**的访问权限，点「允许」后可点击 **测试连接** 验证。

### 服务商说明

- **DeepSeek**：V4 系列默认开启思考模式，扩展对 `api.deepseek.com` 自动附加 `"thinking": {"type": "disabled"}` 以减少延迟和额外 token；其他服务商不带此字段。
- **Ollama**：需设置环境变量 `OLLAMA_ORIGINS=chrome-extension://*` 后启动 Ollama，以允许扩展跨域请求。
- **推理模型**：解析响应前自动剥离 `<think>…</think>` 块与 Markdown 代码围栏。

## 使用方法

| 操作 | 方式 |
|---|---|
| 翻译当前网页 / 展开或收起 Google Docs 侧栏 | 点击工具栏图标，或按 **Alt+A** |
| 在双语与原文之间切换 | 再按一次图标 / **Alt+A**，或点击页面右下角状态胶囊 |
| 划词翻译 | 选中文字后右键 → **翻译选中文字**，或按 **Alt+S** |
| 关闭划词小窗 | 按 **Esc**、点击小窗外部或点 **关闭** |

> 可在 `chrome://extensions/shortcuts` 自定义快捷键。Chrome 禁止扩展在 `chrome://` 页面和 Chrome 网上应用店运行。

### 状态指示

| 状态 | 图标角标 | 页面胶囊 | 说明 |
|---|---|---|---|
| 翻译中 | `…`（蓝） | `翻译中…` | 有批次正在请求接口 |
| 双语（译为中文） | `译`（绿） | `双语 · 译为中文` | 外文网页双语模式已开启 |
| 双语（译为英文） | `EN`（绿） | `双语 · 译为英文` | 中文网页双语模式已开启 |
| 翻译失败 | `!`（红） | `翻译失败` | 接口或网络报错；修正配置后按两次图标重试 |
| 原文 | *（无）* | `已切回原文` *（自动隐藏）* | 已隐藏译文，页面恢复干净原文 |

### 代码与公式保护

| 处理策略 | 覆盖范围 |
|---|---|
| **整块跳过不翻译** | `<pre>`、块级 `<code>`、语法高亮器（`.hljs`、`.prism-code`、`.shiki`、`.mw-highlight`、`.codehilite`、`.sourceCode`）、网页编辑器（`CodeMirror`、`Monaco`、`Ace`）、GitHub/Diff/Notion/Slack/Sphinx 代码区、等宽预格式化块、代码块语言标签、独立公式（`.katex-display`、`mjx-container[display='true']`、`.ltx_equation`）、纯文本 CLI/JSON/URL/文件路径/标识符/代码片段、图标字体、隐藏及 `sr-only` 文本、表单控件、`contenteditable`、`[translate="no"]`、`.notranslate` |
| **行内占位原样保留** | `<code>`、`<kbd>`、`<samp>`、`<var>`、`<tt>`、行内等宽 `<span>`、行内数学公式（`.katex`、`MathJax`、`<math>`、`.mwe-math-element`）——发往模型前替换为无冲突占位符，译文渲染时原样还原；若整段仅有代码无散文则整段跳过 |

### 嵌入框架与 Google Docs

- **嵌入框架（iframe）**：自动翻译同源 iframe。受 `activeTab` 限制无法直接注入跨域或 sandbox iframe；若此类框架占视口 ≥ 1/4，会弹出提示并提供「在新标签页打开」链接。
- **Google Docs**：在文档编辑页点击图标后，会在右侧打开可拖宽的双语侧栏而不离开编辑态。侧栏优先同源拉取 `/export?format=html`（保留标题、表格、列表与等宽代码样式），组织策略禁导出时自动降级 `/mobilebasic`。内置 HTML/CSS 清洗、`h1–h4` 目录跳转、双语/原文切换、刷新（未修改段落直接命中缓存）、宽屏切换、新标签页打开 `/mobilebasic` 以及侧栏内 `Alt+S` 划词翻译。不支持 Google 表格和幻灯片。

## 隐私与权限

| 权限 | 用途与边界 |
|---|---|
| `activeTab` + `scripting` | 仅在你点击图标、右键菜单或按快捷键时向当前标签页按需注入脚本 |
| `storage` | 将服务商配置与 API Key 保存在本机 `chrome.storage.local`（不随账号云同步） |
| `contextMenus` | 注册右键菜单「翻译选中文字」 |
| 可选主机权限 | 仅在保存或测试配置时申请你填写的 API 域名权限 |

- API Key 只会通过 `Authorization: Bearer <key>` 发往你配置的接口。
- 正在翻译的页面正文会发往该接口，请选择你信任的服务商。

## 代码结构

```text
extension/
├── manifest.json   MV3 清单（无常驻网站权限）
├── background.js   Service Worker：按需注入、LRU 缓存与单飞去重、并发上限（4）、标签页角标
├── content.js      DOM 与 Shadow DOM 分段引擎、代码/公式保护、中英自动判定、按需分批翻译
├── gdocs.js        Google Docs 同页双语侧栏（/export?format=html + /mobilebasic 降级与安全清洗）
├── selection.js    独立 Shadow DOM 划词小窗（含剪贴板降级）
├── options.html/js 极简设置页
└── icons/          PNG 工具栏图标
```

- **视口懒加载与分批**：通过 `IntersectionObserver`（600px 预加载边距）按批发送（每批最多 16 段 / 3000 字符），若模型未遵守 JSON 数组格式则自动退化为逐条请求。
- **缓存与去重**：内存中按 LRU 缓存最近 3000 条译文（键含 API 地址、模型、目标语言、原文），并对并发的相同文本请求做单飞去重。
- **安全渲染**：所有译文均以 `textContent` 写入 `<font class="mt-tr">`，绝不按 HTML 解析；Google Docs 拉取的 HTML 先经 `DOMParser` 清洗再挂载至 Shadow DOM。

## 开发与测试

无需构建：编辑 `extension/` 下文件后，在 `chrome://extensions` 点击 **重新加载** 即可生效。

### 离线端到端测试

`test/run.sh` 通过 CDP 驱动无界面 Chrome 执行 **56 项离线 E2E 检查**（本机模拟 OpenAI 接口 `test/mock_openai.py`、静态测试站 `test/serve_site.py`、本机 HTTPS Google Docs 模拟服务 `test/mock_docs.py`），严格验证**没有任何外部网络请求离开本机**且**没有任何代码/行内代码/图标连字/`sr-only` 文本泄露到 LLM 请求**。

依赖：Python 3、Node.js 22+、OpenSSL，以及 **Chrome for Testing 或 Chromium**（品牌版 Google Chrome 137+ 默认忽略 `--load-extension`）。

```bash
test/run.sh /path/to/chrome-for-testing

# 若默认本机端口（18080 / 18081 / 18443）已被占用，可通过环境变量覆盖：
MOCK_PORT=28080 SITE_PORT=28081 DOCS_PORT=28443 test/run.sh /path/to/chrome-for-testing
```

### 打包与图标

```bash
scripts/package.sh                                         # 生成 dist/minimal-bilingual-translate-<版本>.zip 与 .sha256
python3 tools/make_icons.py extension/icons [字体.ttc]      # 重新生成 PNG 图标（需 Pillow + Noto Sans CJK）
```

## 已知限制

- 扩展界面仅提供中文；翻译方向固定为外文 → 简体中文、中文 → 英文。
- 受 `activeTab` 限制无法直接翻译跨域及 sandbox iframe（通过提示链接在新标签页打开后翻译）。
- 不支持 Google 表格、幻灯片、浏览器内置 PDF 查看器及纯 canvas 应用。
- 翻译速度与质量取决于所选大模型。

## 许可证

[MIT + No Capture License (MITNC-1.1)](LICENSE)（SPDX: `LicenseRef-MITNC-1.1`）。
这是一个带有排除条款的源码可用许可证，完整条款详见 [LICENSE](LICENSE) 与[上游协议文本](https://github.com/the-shop/mitnc/blob/v1.1/LICENSE)。
