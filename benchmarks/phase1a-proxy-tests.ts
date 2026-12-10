import { WalBudgetLedger } from "../packages/finops-core/src/ledger";
import { OsKeychain } from "../packages/finops-core/src/keychain";
import { startDevProxy } from "../apps/dev-daemon/src/proxy";
import { unlinkSync, existsSync } from "node:fs";

console.log("=== KIỂM THỬ PROXY PASSTHROUGH, STREAM CANCELLATION & BẢO MẬT LOCAL ===\n");

// 1. Kiểm thử OS Keychain & Secret Redaction
const testSecret = "sk-proj-9876543210abcdefSecretKeyTest";
OsKeychain.setSecret("test_provider", testSecret);
const loadedSecret = OsKeychain.getSecret("test_provider");
const redactedLog = OsKeychain.redact(`Authorization: Bearer ${testSecret} failed`);

console.log("1️⃣ [OS Keychain & Log Redaction]");
console.log("   Đọc từ Windows Credential Manager:", loadedSecret === testSecret ? "✅ ĐẠT (Khớp 100%)" : "❌ LỖI");
console.log("   Che giấu secret trong log:", !redactedLog.includes(testSecret) && redactedLog.includes("***REDACTED***") ? "✅ ĐẠT" : "❌ LỖI");

// 2. Dựng Mock Upstream SSE Server (phát 5 gói stream chậm)
const mockUpstream = Bun.serve({
  hostname: "127.0.0.1",
  port: 18099,
  fetch() {
    const stream = new ReadableStream({
      async start(controller) {
        for (let i = 1; i <= 5; i++) {
          controller.enqueue(new TextEncoder().encode(`data: {"chunk":${i}}\n\n`));
          await Bun.sleep(40);
        }
        controller.close();
      },
    });
    return new Response(stream, { headers: { "content-type": "text/event-stream" } });
  },
});

const testDb = "benchmarks/test-proxy-ledger.db";
for (const ext of ["", "-wal", "-shm"]) {
  if (existsSync(testDb + ext)) unlinkSync(testDb + ext);
}

const BUDGET = 500_000_000;
const RESERVE = 100_000_000;
const ledger = new WalBudgetLedger(testDb, BUDGET);
const { server: proxy, sessionToken } = startDevProxy(ledger, {
  port: 18080,
  upstreamBaseUrl: "http://127.0.0.1:18099",
  providerName: "test_provider",
  pricingVersion: "v2026-12",
  defaultReserveMicroCents: RESERVE,
});

const baseUrl = "http://127.0.0.1:18080";

// 3. Kiểm thử Bảo vệ Loopback UI (/admin/status)
const badOriginRes = await fetch(`${baseUrl}/admin/status`, {
  headers: { origin: "https://evil-site.com", "x-devos-session": sessionToken },
});
const noTokenRes = await fetch(`${baseUrl}/admin/status`);
const validAdminRes = await fetch(`${baseUrl}/admin/status`, {
  headers: { "x-devos-session": sessionToken },
});

console.log("\n2️⃣ [Loopback UI & CSRF/Session Guard]");
console.log(
  "   Chặn Origin lạ (403) & thiếu Token (401):",
  badOriginRes.status === 403 && noTokenRes.status === 401 && validAdminRes.status === 200 ? "✅ ĐẠT" : "❌ LỖI"
);

// 4. Kiểm thử Test #6: Client Stream Cancellation Accounting
const clientAbort = new AbortController();
const streamRes = await fetch(`${baseUrl}/v1/chat/completions`, {
  method: "POST",
  headers: { "x-devos-request-id": "req_cancel_01" },
  signal: clientAbort.signal,
});

const reader = streamRes.body!.getReader();
await reader.read();
await reader.cancel();
clientAbort.abort();
await Bun.sleep(60);

const txCancel = ledger.getTransaction("req_cancel_01");
const poolAfterCancel = ledger.getPoolState();

console.log("\n3️⃣ [Test #6 - Client Stream Cancellation Accounting]");
console.log("   Trạng thái sau khi client ngắt stream:", txCancel?.state);
console.log(
  "   Tiền giữ nguyên trong Outstanding Allocations:",
  poolAfterCancel.outstanding_allocations === RESERVE ? "✅ ĐẠT (Chờ đối soát, không hoàn nhầm)" : "❌ LỖI"
);

// Dọn dẹp
proxy.stop(true);
mockUpstream.stop(true);
ledger.close();
for (const f of [testDb, testDb + "-wal", testDb + "-shm"]) {
  if (existsSync(f)) unlinkSync(f);
}
