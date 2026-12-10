import { Hono } from "hono";
import { writeFileSync, readFileSync, existsSync, mkdirSync, cpSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

const CONFIG_PATH = join(homedir(), ".devos", "config.json");

export function loadConfig(): { apiKey: string } {
  if (existsSync(CONFIG_PATH)) return JSON.parse(readFileSync(CONFIG_PATH, "utf-8"));
  return { apiKey: process.env.GEMINI_API_KEY || "" };
}

export function createWizardApp(getStats: () => any) {
  const app = new Hono();

  app.post("/api/save-key", async (c) => {
    const { apiKey } = await c.req.json();
    mkdirSync(join(homedir(), ".devos"), { recursive: true });
    writeFileSync(CONFIG_PATH, JSON.stringify({ apiKey: apiKey.trim() }, null, 2));
    return c.json({ ok: true });
  });

  app.post("/api/install-global", (c) => {
    const home = homedir();
    // Tự động cài bộ Skills vào thư mục toàn cục của Gemini CLI & Claude Code
    const targets = [join(home, ".gemini", "skills"), join(home, ".claude", "skills")];
    for (const dir of targets) {
      mkdirSync(dir, { recursive: true });
      cpSync("skills", dir, { recursive: true });
    }
    return c.json({
      ok: true,
      message: "Đã cài đặt tự động Bộ Skills + Smart MCP Hub vào máy của bạn! Các công cụ AI sẽ tự động nhận diện."
    });
  });

  app.get("/", (c) => {
    const cfg = loadConfig();
    const stats = getStats();
    const pct = stats.totalBaseline > 0 ? ((stats.totalSaved / stats.totalBaseline) * 100).toFixed(1) : "0.0";

    return c.html(`<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <title>DevOS Control Center</title>
  <script src="https://cdn.tailwindcss.com"></script>
</head>
<body class="bg-slate-950 text-slate-100 font-sans min-h-screen p-8">
  <div class="max-w-3xl mx-auto space-y-8">
    <div class="flex items-center justify-between border-b border-slate-800 pb-4">
      <div>
        <h1 class="text-2xl font-bold text-emerald-400">⚡ DevOS Control Center v2.0</h1>
        <p class="text-slate-400 text-sm">AST Pruner • Semantic Cache • Smart MCP Hub • Multi-Skill OS</p>
      </div>
      <span class="px-3 py-1 bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 rounded-full text-xs">Active: :8080 & :8081</span>
    </div>

    <div class="grid grid-cols-3 gap-4">
      <div class="bg-slate-900 p-5 rounded-xl border border-slate-800">
        <div class="text-slate-400 text-xs">CHI PHÍ GỐC</div>
        <div class="text-2xl font-bold mt-1">$${stats.totalBaseline.toFixed(4)}</div>
      </div>
      <div class="bg-slate-900 p-5 rounded-xl border border-slate-800">
        <div class="text-slate-400 text-xs">CHI PHÍ THỰC TẾ</div>
        <div class="text-2xl font-bold mt-1 text-sky-400">$${stats.totalActual.toFixed(4)}</div>
      </div>
      <div class="bg-emerald-950/40 p-5 rounded-xl border border-emerald-500/40">
        <div class="text-emerald-400 text-xs">TIỀN ĐÃ TIẾT KIỆM</div>
        <div class="text-2xl font-bold mt-1 text-emerald-400">$${stats.totalSaved.toFixed(4)} (-${pct}%)</div>
      </div>
    </div>

    <div class="bg-slate-900 p-6 rounded-xl border border-slate-800 space-y-6">
      <h2 class="text-lg font-semibold">🚀 Cài đặt 3 bước siêu đơn giản</h2>
      <div>
        <label class="text-sm text-emerald-400 block mb-2">Bước 1 & 2: Dán Google Gemini API Key:</label>
        <div class="flex gap-2">
          <input id="apiKey" type="password" value="${cfg.apiKey}" placeholder="AIzaSy..." class="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm" />
          <button onclick="saveKey()" class="bg-emerald-600 hover:bg-emerald-500 px-5 py-2 rounded-lg text-sm font-medium">Lưu Key</button>
        </div>
      </div>
      <div class="border-t border-slate-800 pt-4 space-y-3">
        <div class="text-sm text-emerald-400 font-medium">Bước 3: Kích hoạt tự động Skills & Smart MCP Hub</div>
        <button onclick="installGlobal()" class="bg-sky-600 hover:bg-sky-500 px-5 py-2.5 rounded-lg text-sm font-medium">
          ⚡ 1-Click Cài đặt Bộ Skills vào Máy Tính
        </button>
        <div id="msg" class="text-xs text-emerald-400 mt-2"></div>
        <div class="text-xs text-slate-400 pt-2">
          • Cổng Proxy cho IDE (Cursor / Cline / Roo Code): <code class="bg-slate-800 px-2 py-0.5 rounded text-emerald-300">http://localhost:8080/v1</code><br/>
          • Cổng Smart MCP Hub (Lazy-Loading & Nén Log): <code class="bg-slate-800 px-2 py-0.5 rounded text-sky-300">http://localhost:8081/mcp/tools</code>
        </div>
      </div>
    </div>
  </div>
  <script>
    async function saveKey() {
      const apiKey = document.getElementById('apiKey').value;
      await fetch('/api/save-key', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ apiKey }) });
      document.getElementById('msg').innerText = '✅ Đã lưu API Key thành công!';
    }
    async function installGlobal() {
      const res = await fetch('/api/install-global', { method: 'POST' });
      const data = await res.json();
      document.getElementById('msg').innerText = '✅ ' + data.message;
    }
  </script>
</body>
</html>`);
  });

  return app;
}
