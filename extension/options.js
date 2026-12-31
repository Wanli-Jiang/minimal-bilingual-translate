const PRESETS = [
  { id: "deepseek", name: "DeepSeek", apiUrl: "https://api.deepseek.com", model: "deepseek-flash", hint: "" },
  { id: "openai", name: "OpenAI", apiUrl: "https://api.openai.com/v1", model: "gpt-4o-mini", hint: "" },
  { id: "openrouter", name: "OpenRouter", apiUrl: "https://openrouter.ai/api/v1", model: "", hint: "" },
  {
    id: "ollama",
    name: "Ollama（本机）",
    apiUrl: "http://localhost:11434/v1",
    model: "",
    hint: "本机 Ollama 需设置环境变量 OLLAMA_ORIGINS=chrome-extension://* 才允许扩展访问。",
  },
  { id: "custom", name: "自定义", apiUrl: "", model: "", hint: "" },
];

const $ = (id) => document.getElementById(id);
const fields = { preset: $("preset"), apiUrl: $("apiUrl"), model: $("model"), apiKey: $("apiKey") };
const saveBtn = $("save");
const testBtn = $("test");
const hintEl = $("providerHint");

function setStatus(text, kind = "") {
  $("status").textContent = text;
  $("status").className = kind;
}

function setBusy(busy) {
  saveBtn.disabled = busy;
  testBtn.disabled = busy;
}

function readForm() {
  return {
    apiUrl: fields.apiUrl.value.trim(),
    model: fields.model.value.trim(),
    apiKey: fields.apiKey.value.trim(),
  };
}

function matchPreset(apiUrl) {
  const normalized = apiUrl.replace(/\/+$/, "");
  return PRESETS.find((p) => p.apiUrl && p.apiUrl === normalized)?.id ?? "custom";
}

function updateHint(presetId) {
  const preset = PRESETS.find((p) => p.id === presetId);
  hintEl.textContent = preset?.hint ?? "";
  hintEl.hidden = !hintEl.textContent;
}

// Host access is requested strictly for the configured API origin when saving or testing.
function requestHostAccess(apiUrl) {
  let origin;
  try {
    const url = new URL(apiUrl);
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error();
    origin = `${url.protocol}//${url.hostname}/*`;
  } catch {
    return Promise.reject(new Error("API 地址不是有效的 http(s) 地址"));
  }
  return chrome.permissions.request({ origins: [origin] }).then((granted) => {
    if (!granted) throw new Error(`没有获得访问 ${origin} 的权限`);
  });
}

async function handleSave() {
  const cfg = readForm();
  if (!cfg.apiUrl || !cfg.model) return setStatus("请填写 API 地址和模型", "err");
  setBusy(true);
  try {
    await requestHostAccess(cfg.apiUrl);
    await chrome.storage.local.set(cfg);
    setStatus("已保存", "ok");
  } catch (error) {
    setStatus(String(error?.message ?? error), "err");
  } finally {
    setBusy(false);
  }
}

async function handleTest() {
  const cfg = readForm();
  if (!cfg.apiUrl || !cfg.model) return setStatus("请填写 API 地址和模型", "err");
  setBusy(true);
  setStatus("测试中…");
  const started = performance.now();
  try {
    await requestHostAccess(cfg.apiUrl);
    const response = await chrome.runtime.sendMessage({
      type: "translate",
      texts: ["The quick brown fox jumps over the lazy dog."],
      config: cfg,
    });
    if (!response?.ok) throw new Error(response?.error ?? "未知错误");
    setStatus(`连接成功（${Math.round(performance.now() - started)} ms）：${response.translations[0]}`, "ok");
  } catch (error) {
    setStatus(`连接失败：${error?.message ?? error}`, "err");
  } finally {
    setBusy(false);
  }
}

for (const preset of PRESETS) fields.preset.add(new Option(preset.name, preset.id));

fields.preset.addEventListener("change", () => {
  const preset = PRESETS.find((p) => p.id === fields.preset.value);
  updateHint(preset.id);
  if (preset.id === "custom") return;
  fields.apiUrl.value = preset.apiUrl;
  fields.model.value = preset.model;
  fields.model.placeholder = preset.model ? "" : "填写模型名";
});

fields.apiUrl.addEventListener("input", () => {
  const id = matchPreset(fields.apiUrl.value);
  fields.preset.value = id;
  updateHint(id);
});

$("reveal").addEventListener("click", () => {
  const hidden = fields.apiKey.type === "password";
  fields.apiKey.type = hidden ? "text" : "password";
  $("reveal").textContent = hidden ? "隐藏" : "显示";
});

saveBtn.addEventListener("click", handleSave);
testBtn.addEventListener("click", handleTest);
document.addEventListener("keydown", (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key === "Enter") handleSave();
});

chrome.storage.local.get(["apiUrl", "model", "apiKey"]).then((saved) => {
  const initial = saved.apiUrl ? saved : PRESETS[0];
  fields.apiUrl.value = initial.apiUrl ?? "";
  fields.model.value = initial.model ?? "";
  fields.apiKey.value = saved.apiKey ?? "";
  const id = matchPreset(fields.apiUrl.value);
  fields.preset.value = id;
  updateHint(id);
});
