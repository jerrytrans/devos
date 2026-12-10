import { Database } from "bun:sqlite";

export type TxState =
  | "RESERVED"
  | "DISPATCH_INTENT"
  | "DISPATCHED"
  | "SETTLED"
  | "UNKNOWN"
  | "RECONCILED"
  | "RELEASED";

export interface LedgerEntry {
  request_id: string;
  task_id: string;
  attempt_id: string;
  pricing_version: string;
  state: TxState;
  reserved_micro_cents: number;
  settled_micro_cents: number;
  created_at: number;
  updated_at: number;
}

export class WalBudgetLedger {
  private db: Database;

  constructor(dbPath: string, totalBudgetMicroCents?: number) {
    this.db = new Database(dbPath, { create: true });
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA synchronous = FULL;");
    this.initSchema(totalBudgetMicroCents);
  }

  private initSchema(initialBudget?: number) {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS budget_pool (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        budget_limit INTEGER NOT NULL CHECK (budget_limit >= 0),
        settled_spend INTEGER NOT NULL CHECK (settled_spend >= 0),
        outstanding_allocations INTEGER NOT NULL CHECK (outstanding_allocations >= 0),
        unallocated_balance INTEGER NOT NULL CHECK (unallocated_balance >= 0),
        CHECK (settled_spend + outstanding_allocations + unallocated_balance = budget_limit)
      );

      CREATE TABLE IF NOT EXISTS transactions (
        request_id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        attempt_id TEXT NOT NULL,
        pricing_version TEXT NOT NULL,
        state TEXT NOT NULL,
        reserved_micro_cents INTEGER NOT NULL CHECK (reserved_micro_cents >= 0),
        settled_micro_cents INTEGER NOT NULL DEFAULT 0 CHECK (settled_micro_cents >= 0),
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);

    if (initialBudget !== undefined) {
      const existing = this.db.query("SELECT id FROM budget_pool WHERE id = 1").get();
      if (!existing) {
        this.db.run(
          "INSERT INTO budget_pool (id, budget_limit, settled_spend, outstanding_allocations, unallocated_balance) VALUES (1, ?, 0, 0, ?)",
          [initialBudget, initialBudget]
        );
      }
    }
  }

  // Bước 1: Tạm giữ ngân sách nguyên tử (RESERVED)
  reserve(requestId: string, taskId: string, attemptId: string, pricingVersion: string, maxCostMicroCents: number): void {
    const tx = this.db.transaction(() => {
      const pool = this.db.query("SELECT * FROM budget_pool WHERE id = 1").get() as any;
      if (!pool || pool.unallocated_balance < maxCostMicroCents) {
        throw new Error(`BUDGET_EXCEEDED: Cần ${maxCostMicroCents}, khả dụng ${pool?.unallocated_balance ?? 0}`);
      }

      const now = Date.now();
      this.db.run(
        `UPDATE budget_pool 
         SET outstanding_allocations = outstanding_allocations + ?,
             unallocated_balance = unallocated_balance - ?
         WHERE id = 1`,
        [maxCostMicroCents, maxCostMicroCents]
      );

      this.db.run(
        `INSERT INTO transactions (request_id, task_id, attempt_id, pricing_version, state, reserved_micro_cents, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'RESERVED', ?, ?, ?)`,
        [requestId, taskId, attemptId, pricingVersion, maxCostMicroCents, now, now]
      );
    });
    tx();
  }

  // Bước 2: Bắt buộc ghi bền vững DISPATCH_INTENT TRƯỚC KHI gửi gói tin ra mạng
  markDispatchIntent(requestId: string): void {
    const res = this.db.run(
      `UPDATE transactions SET state = 'DISPATCH_INTENT', updated_at = ? WHERE request_id = ? AND state = 'RESERVED'`,
      [Date.now(), requestId]
    );
    if (res.changes === 0) throw new Error(`INVALID_STATE_TRANSITION: Không thể chuyển sang DISPATCH_INTENT cho ${requestId}`);
  }

  // Bước 3: Xác nhận gói tin đã gửi đi (DISPATCHED)
  markDispatched(requestId: string): void {
    const res = this.db.run(
      `UPDATE transactions SET state = 'DISPATCHED', updated_at = ? WHERE request_id = ? AND state = 'DISPATCH_INTENT'`,
      [Date.now(), requestId]
    );
    if (res.changes === 0) throw new Error(`INVALID_STATE_TRANSITION: Không thể chuyển sang DISPATCHED cho ${requestId}`);
  }

  // Bước 4A: Hoàn tất & quyết toán usage thực tế (SETTLED) - Idempotent
  settle(requestId: string, actualCostMicroCents: number): void {
    const tx = this.db.transaction(() => {
      const row = this.db.query("SELECT * FROM transactions WHERE request_id = ?").get(requestId) as LedgerEntry | null;
      if (!row) throw new Error(`NOT_FOUND: ${requestId}`);
      if (row.state === "SETTLED" || row.state === "RECONCILED") return; // Idempotent

      if (!["DISPATCH_INTENT", "DISPATCHED", "UNKNOWN"].includes(row.state)) {
        throw new Error(`INVALID_SETTLE_STATE: ${row.state}`);
      }

      const refund = Math.max(0, row.reserved_micro_cents - actualCostMicroCents);
      const extra = Math.max(0, actualCostMicroCents - row.reserved_micro_cents);

      this.db.run(
        `UPDATE budget_pool 
         SET settled_spend = settled_spend + ?,
             outstanding_allocations = outstanding_allocations - ?,
             unallocated_balance = unallocated_balance + ? - ?
         WHERE id = 1`,
        [actualCostMicroCents, row.reserved_micro_cents, refund, extra]
      );

      const nextState = row.state === "UNKNOWN" ? "RECONCILED" : "SETTLED";
      this.db.run(
        `UPDATE transactions SET state = ?, settled_micro_cents = ?, updated_at = ? WHERE request_id = ?`,
        [nextState, actualCostMicroCents, Date.now(), requestId]
      );
    });
    tx();
  }

  // Bước 4B: Giải phóng (Chỉ hợp lệ khi chưa chạm mốc DISPATCH_INTENT)
  releaseBeforeIntent(requestId: string): void {
    const tx = this.db.transaction(() => {
      const row = this.db.query("SELECT * FROM transactions WHERE request_id = ?").get(requestId) as LedgerEntry | null;
      if (!row || row.state !== "RESERVED") {
        throw new Error(`CANNOT_RELEASE: Chỉ được giải phóng khi ở trạng thái RESERVED (hiện tại: ${row?.state})`);
      }

      this.db.run(
        `UPDATE budget_pool 
         SET outstanding_allocations = outstanding_allocations - ?,
             unallocated_balance = unallocated_balance + ?
         WHERE id = 1`,
        [row.reserved_micro_cents, row.reserved_micro_cents]
      );

      this.db.run(`UPDATE transactions SET state = 'RELEASED', updated_at = ? WHERE request_id = ?`, [Date.now(), requestId]);
    });
    tx();
  }

  // Phục hồi sau crash: Mọi giao dịch ở DISPATCH_INTENT hoặc DISPATCHED phải chuyển thành UNKNOWN (KHÔNG hoàn tiền!)
  recoverAfterCrash(): number {
    const res = this.db.run(
      `UPDATE transactions SET state = 'UNKNOWN', updated_at = ? WHERE state IN ('DISPATCH_INTENT', 'DISPATCHED')`,
      [Date.now()]
    );
    return res.changes;
  }

  getTransaction(requestId: string): LedgerEntry | null {
    return this.db.query("SELECT * FROM transactions WHERE request_id = ?").get(requestId) as LedgerEntry | null;
  }

  getPoolState() {
    return this.db.query("SELECT * FROM budget_pool WHERE id = 1").get() as {
      budget_limit: number;
      settled_spend: number;
      outstanding_allocations: number;
      unallocated_balance: number;
    };
  }

  close() {
    this.db.close();
  }
}
