import { Hono } from "hono";
import { writeFileSync, readFileSync, existsSync, mkdirSync, cpSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

const CONFIG_PATH = join(homedir(), ".devos", "config.json");

export function loadConfig(): { apiKey: string; teamToken?: string; cloudUrl?: string; companyPrompt?: string } {
  if (existsSync(CONFIG_PATH)) return JSON.parse(readFileSync(CONFIG_PATH, "utf-8"));
  return { apiKey: process.env.GEMINI_API_KEY || "", teamToken: "", cloudUrl: "http://localhost:8082", companyPrompt: "" };
}

export function createWizardApp(getStats: () => any) {
  const app = new Hono();

  app.post("/api/save-config", async (c) => {
    const body = await c.req.json();
    const current = loadConfig();
    mkdirSync(join(homedir(), ".devos"), { recursive: true });
    writeFileSync(CONFIG_PATH, JSON.stringify({ ...current, ...body }, null, 2));
    return c.json({ ok: true });
  });

  app.post("/api/install-global", (c) => {
    const home = homedir();
    const targets = [join(home, ".gemini", "skills"), join(home, ".claude", "skills")];
    for (const dir of targets) {
      mkdirSync(dir, { recursive: true });
      cpSync("skills", dir, { recursive: true });
    }
    return c.json({ ok: true, message: "Đã cài đặt tự động Bộ Skills + Smart MCP Hub vào máy tính!" });
  });

  app.get("/", (c) => {
    const cfg = loadConfig();
    const stats = getStats();
    const pct = stats.totalBaseline > 0 ? ((stats.totalSaved / stats.totalBaseline) * 100).toFixed(1) : "0.0";

    return c.html(`<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <title>DevOS v3.0 — Unified Control Center</title>
  <script src="https://cdn.tailwindcss.com"></script>
</head>
<body class="bg-slate-950 text-slate-100 font-sans min-h-screen p-6 md:p-10">
  <div class="max-w-4xl mx-auto space-y-6">
    <!-- Header -->
    <div class="flex flex-wrap items-center justify-between border-b border-slate-800 pb-4 gap-4">
      <div>
        <h1 class="text-2xl font-bold text-emerald-400">⚡ DevOS Control Center v3.0</h1>
        <p class="text-slate-400 text-sm">Nền tảng tối ưu 90% chi phí AI cho Cá nhân • Nhóm • Doanh nghiệp</p>
      </div>
      <span class="px-3 py-1 bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 rounded-full text-xs">
        ● Đang hoạt động (Proxy :8080 | MCP :8081 | Cloud :8082)
      </span>
    </div>

    <!-- FinOps KPI Cards -->
    <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
      <div class="bg-slate-900 p-5 rounded-xl border border-slate-800">
        <div class="text-slate-400 text-xs uppercase">Chi phí gốc (Chưa tối ưu)</div>
        <div class="text-2xl font-bold mt-1 text-slate-300">$${stats.totalBaseline.toFixed(4)}</div>
      </div>
      <div class="bg-slate-900 p-5 rounded-xl border border-slate-800">
        <div class="text-slate-400 text-xs uppercase">Chi phí thực tế qua DevOS</div>
        <div class="text-2xl font-bold mt-1 text-sky-400">$${stats.totalActual.toFixed(4)}</div>
      </div>
      <div class="bg-emerald-950/40 p-5 rounded-xl border border-emerald-500/40">
        <div class="text-emerald-400 text-xs uppercase">Tổng tiền tiết kiệm được</div>
        <div class="text-2xl font-bold mt-1 text-emerald-400">$${stats.totalSaved.toFixed(4)} (-${pct}%)</div>
      </div>
    </div>

    <!-- Navigation Tabs -->
    <div class="flex gap-2 border-b border-slate-800 pb-2">
      <button onclick="switchTab('tab1')" id="btn-tab1" class="px-4 py-2 rounded-lg text-sm font-medium bg-emerald-600 text-white">1. Cá nhân (Local Setup)</button>
      <button onclick="switchTab('tab2')" id="btn-tab2" class="px-4 py-2 rounded-lg text-sm font-medium bg-slate-900 text-slate-400 hover:text-white">2. Nhóm / Team Sync</button>
      <button onclick="switchTab('tab3')" id="btn-tab3" class="px-4 py-2 rounded-lg text-sm font-medium bg-slate-900 text-slate-400 hover:text-white">3. Doanh nghiệp & CSKH Shield</button>
    </div>

    <!-- TAB 1: CÁ NHÂN -->
    <div id="tab1" class="bg-slate-900 p-6 rounded-xl border border-slate-800 space-y-5">
      <h2 class="text-lg font-semibold text-emerald-400">🚀 Thiết lập Cá nhân (3 Bước — 60 Giây)</h2>
      <div>
        <label class="text-sm text-slate-300 block mb-2">Bước 1: Dán Google Gemini API Key:</label>
        <div class="flex gap-2">
          <input id="apiKey" type="password" value="${cfg.apiKey}" placeholder="AIzaSy..." class="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm" />
          <button onclick="saveAll()" class="bg-emerald-600 hover:bg-emerald-500 px-5 py-2 rounded-lg text-sm font-medium">Lưu cấu hình</button>
        </div>
      </div>
      <div class="border-t border-slate-800 pt-4 space-y-3">
        <div class="text-sm text-slate-300 font-medium">Bước 2: Cài đặt Bộ Skills & Smart MCP Hub vào máy</div>
        <button onclick="installGlobal()" class="bg-sky-600 hover:bg-sky-500 px-5 py-2.5 rounded-lg text-sm font-medium">⚡ 1-Click Cài đặt Tự động</button>
      </div>
      <div class="border-t border-slate-800 pt-4 text-xs text-slate-400">
        <b>Bước 3:</b> Trong Cursor / VS Code / Cline, chọn <b>OpenAI Compatible</b> và nhập Base URL: <code class="bg-slate-800 px-2 py-0.5 rounded text-emerald-300">http://localhost:8080/v1</code>
      </div>
    </div>

    <!-- TAB 2: NHÓM / TEAM -->
    <div id="tab2" class="hidden bg-slate-900 p-6 rounded-xl border border-slate-800 space-y-5">
      <h2 class="text-lg font-semibold text-sky-400">👥 Đồng bộ Nhóm (Dùng chung Bộ nhớ đệm & Quy tắc)</h2>
      <p class="text-xs text-slate-400">Cả nhóm dùng chung bộ nhớ đệm câu hỏi/lỗi để không bao giờ tốn tiền hỏi lại những vấn đề đồng nghiệp đã giải quyết.</p>
      <div class="space-y-3">
        <div>
          <label class="text-xs text-slate-400 block mb-1">Đường dẫn Cloud Gateway của nhóm:</label>
          <input id="cloudUrl" type="text" value="${cfg.cloudUrl || 'http://localhost:8082'}" class="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm" />
        </div>
        <div>
          <label class="text-xs text-slate-400 block mb-1">Mã mời nhóm (Team Token):</label>
          <div class="flex gap-2">
            <input id="teamToken" type="text" value="${cfg.teamToken || ''}" placeholder="Nhập mã nhóm hoặc bấm Tạo mã mới..." class="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm" />
            <button onclick="genToken()" class="bg-slate-800 hover:bg-slate-700 px-4 py-2 rounded-lg text-xs">Tạo mã mới</button>
            <button onclick="saveAll()" class="bg-sky-600 hover:bg-sky-500 px-5 py-2 rounded-lg text-sm font-medium">Kết nối Nhóm</button>
          </div>
        </div>
      </div>
    </div>

    <!-- TAB 3: DOANH NGHIỆP & CSKH SHIELD -->
    <div id="tab3" class="hidden bg-slate-900 p-6 rounded-xl border border-slate-800 space-y-5">
      <h2 class="text-lg font-semibold text-amber-400">🏢 Lá Chắn Tiết Kiệm 90% Chi Phí API CSKH Doanh Nghiệp</h2>
      <p class="text-xs text-slate-400">Tự động chặn tin nhắn chào hỏi/spam ($0), trả lời câu hỏi lặp lại qua Semantic Cache ($0) và ẩn danh dữ liệu mật khách hàng (DLP).</p>
      <div>
        <label class="text-xs text-slate-400 block mb-1">Kịch bản / Thông tin doanh nghiệp (System Prompt gốc):</label>
        <textarea id="companyPrompt" rows="3" placeholder="Ví dụ: Bạn là CSKH của công ty ABC. Giờ làm việc 8h-17h, miễn phí ship đơn từ 500k..." class="w-full bg-slate-950 border border-slate-700 rounded-lg p-3 text-sm">${cfg.companyPrompt || ''}</textarea>
        <button onclick="saveAll()" class="mt-2 bg-amber-600 hover:bg-amber-500 px-5 py-2 rounded-lg text-sm font-medium">Lưu Kịch Bản CSKH</button>
      </div>
      <div class="bg-slate-950 p-4 rounded-lg border border-slate-800 text-xs space-y-1">
        <div class="text-slate-300 font-medium">Endpoint tích hợp vào hệ thống Chatbot CSKH của doanh nghiệp:</div>
        <code class="text-emerald-400 block">POST ${cfg.cloudUrl || 'http://localhost:8082'}/enterprise/customer-chat</code>
      </div>
    </div>

    <div id="globalMsg" class="text-sm text-emerald-400 font-medium"></div>
  </div>

  <script>
    function switchTab(id) {
      ['tab1', 'tab2', 'tab3'].forEach(t => {
        document.getElementById(t).classList.toggle('hidden', t !== id);
        const btn = document.getElementById('btn-' + t);
        btn.className = t === id
          ? 'px-4 py-2 rounded-lg text-sm font-medium bg-emerald-600 text-white'
          : 'px-4 py-2 rounded-lg text-sm font-medium bg-slate-900 text-slate-400 hover:text-white';
      });
    }
    function genToken() {
      document.getElementById('teamToken').value = 'TEAM-' + Math.random().toString(36).substring(2, 10).toUpperCase();
    }
    async function saveAll() {
      const payload = {
        apiKey: document.getElementById('apiKey').value,
        cloudUrl: document.getElementById('cloudUrl').value,
        teamToken: document.getElementById('teamToken').value,
        companyPrompt: document.getElementById('companyPrompt').value,
      };
      await fetch('/api/save-config', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload) });
      document.getElementById('globalMsg').innerText = '✅ Đã lưu toàn bộ cấu hình thành công!';
    }
    async function installGlobal() {
      const res = await fetch('/api/install-global', { method: 'POST' });
      const data = await res.json();
      document.getElementById('globalMsg').innerText = '✅ ' + data.message;
    }
  </script>
</body>
</html>`);
  });

  return app;
}
