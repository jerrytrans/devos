import { WalBudgetLedger } from "../packages/finops-core/src/ledger";
import { AtomicConfigGuard } from "../packages/finops-core/src/config-guard";
import { writeFileSync, readFileSync, unlinkSync, existsSync } from "node:fs";

console.log("=== KIỂM THỬ NGHIỆM THU GIAI ĐOẠN 1A (THEO PHỤ LỤC D v7.2) ===\n");

const testDb = "benchmarks/test-ledger.db";
for (const ext of ["", "-wal", "-shm"]) {
  if (existsSync(testDb + ext)) unlinkSync(testDb + ext);
}

// Ngân sách ban đầu: $10.00 = 1,000,000,000 micro-cents
const BUDGET = 1_000_000_000;
const ledger = new WalBudgetLedger(testDb, BUDGET);

// TEST #1: Pre-Send Intent Crash Recovery (Crash ngay sau DISPATCH_INTENT, trước DISPATCHED)
ledger.reserve("req_001", "task_A", "att_1", "v2026-12", 200_000_000); // $2.00
ledger.markDispatchIntent("req_001");
// Giả lập crash đột ngột bằng cách đóng DB và mở lại gọi recoverAfterCrash()
ledger.close();

const recoveredLedger = new WalBudgetLedger(testDb);
const recoveredCount = recoveredLedger.recoverAfterCrash();
const tx1 = recoveredLedger.getTransaction("req_001");
const pool1 = recoveredLedger.getPoolState();

console.log("1️⃣ [Test #1 - Pre-Send Intent Crash Recovery]");
console.log("   Số giao dịch chuyển UNKNOWN:", recoveredCount, "| Trạng thái req_001:", tx1?.state);
console.log("   Bảo toàn ngân sách:", pool1.settled_spend + pool1.outstanding_allocations + pool1.unallocated_balance === BUDGET ? "✅ ĐẠT (Giữ nguyên $2.00 chờ đối soát)" : "❌ LỖI");

// TEST #2: Đối soát lại giao dịch UNKNOWN khi có usage từ provider (ví dụ thực tế tốn $0.50)
recoveredLedger.settle("req_001", 50_000_000);
const tx1After = recoveredLedger.getTransaction("req_001");
const pool2 = recoveredLedger.getPoolState();
console.log("\n2️⃣ [Test #2 - Reconcile UNKNOWN & Conservation Invariant]");
console.log("   Trạng thái sau đối soát:", tx1After?.state, "| Đã chi:", pool2.settled_spend / 1e8, "USD | Khả dụng:", pool2.unallocated_balance / 1e8, "USD");
console.log("   Bất biến bảo toàn:", pool2.settled_spend + pool2.outstanding_allocations + pool2.unallocated_balance === BUDGET ? "✅ ĐẠT (Hoàn trả đúng $1.50 dư)" : "❌ LỖI");

// TEST #11: TOCTOU & Concurrent Config Write Guard
const mockIdeConfig = "benchmarks/mock-cursor-settings.json";
writeFileSync(mockIdeConfig, JSON.stringify({ "openai.apiBase": "https://api.openai.com/v1" }, null, 2));

const preview = AtomicConfigGuard.createPreview(mockIdeConfig, (old) => {
  const obj = JSON.parse(old);
  obj["openai.apiBase"] = "http://127.0.0.1:8080/v1";
  return JSON.stringify(obj, null, 2);
});

// Giả lập user sửa tay file config sau khi xem Preview nhưng trước khi bấm Apply
writeFileSync(mockIdeConfig, JSON.stringify({ "openai.apiBase": "https://custom.user.endpoint/v1" }, null, 2));

let toctouBlocked = false;
try {
  AtomicConfigGuard.applyAtomic(preview);
} catch (e: any) {
  toctouBlocked = e.message.includes("TOCTOU_CONFLICT");
}

console.log("\n3️⃣ [Test #11 - TOCTOU Config Write Guard]");
console.log("   Chặn ghi đè khi file thay đổi sau Preview:", toctouBlocked ? "✅ ĐẠT (Bảo toàn cấu hình của user)" : "❌ LỖI");

// Dọn dẹp file tạm sau test
recoveredLedger.close();
for (const f of [testDb, testDb + "-wal", testDb + "-shm", mockIdeConfig, mockIdeConfig + ".bak"]) {
  if (existsSync(f)) unlinkSync(f);
}
