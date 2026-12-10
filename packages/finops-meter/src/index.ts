import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

const PRICING: Record<string, { input: number; output: number }> = {
  "gemini-2.5-pro": { input: 1.25, output: 10.0 },
  "gemini-2.5-flash": { input: 0.15, output: 0.60 },
  "gemini-2.5-flash-lite": { input: 0.075, output: 0.30 },
  "local-ollama": { input: 0.0, output: 0.0 },
};

export class FinOpsMeter {
  private db: Database;
  private recentHashes: string[] = [];

  constructor() {
    const devosDir = join(homedir(), ".devos");
    mkdirSync(devosDir, { recursive: true });
    this.db = new Database(join(devosDir, "telemetry.db"));
    this.init();
  }

  private init() {
    this.db.run(`
      CREATE TABLE IF NOT EXISTS logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
        routed_model TEXT,
        input_tokens INTEGER,
        output_tokens INTEGER,
        baseline_usd REAL,
        actual_usd REAL,
        saved_usd REAL,
        cache_hit INTEGER DEFAULT 0
      )
    `);
  }

  public checkLoopGuard(promptHash: string): boolean {
    this.recentHashes.push(promptHash);
    if (this.recentHashes.length > 5) this.recentHashes.shift();
    return this.recentHashes.filter((h) => h === promptHash).length >= 3;
  }

  public record(params: {
    routedModel: string;
    inputTokens: number;
    outputTokens: number;
    cacheHit?: boolean;
  }) {
    const basePrice = PRICING["gemini-2.5-pro"];
    const actualPrice = params.cacheHit
      ? { input: 0, output: 0 }
      : PRICING[params.routedModel] || PRICING["gemini-2.5-flash-lite"];

    const baselineUsd =
      (params.inputTokens / 1_000_000) * basePrice.input +
      (params.outputTokens / 1_000_000) * basePrice.output;

    const actualUsd =
      (params.inputTokens / 1_000_000) * actualPrice.input +
      (params.outputTokens / 1_000_000) * actualPrice.output;

    const savedUsd = Math.max(0, baselineUsd - actualUsd);

    this.db.run(
      `INSERT INTO logs (routed_model, input_tokens, output_tokens, baseline_usd, actual_usd, saved_usd, cache_hit)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [params.routedModel, params.inputTokens, params.outputTokens, baselineUsd, actualUsd, savedUsd, params.cacheHit ? 1 : 0]
    );

    const stats = this.getSummary();
    const pct = baselineUsd > 0 ? Math.round((savedUsd / baselineUsd) * 100) : 100;

    console.log(
      `\x1b[32m💰 [DevOS FinOps]\x1b[0m Model: \x1b[36m${params.routedModel}\x1b[0m | ` +
        `Task: $${actualUsd.toFixed(4)} (Tiết kiệm $${savedUsd.toFixed(4)} / -${pct}%) | ` +
        `Tổng tiết kiệm: \x1b[33m$${stats.totalSaved.toFixed(2)}\x1b[0m`
    );
  }

  public getSummary() {
    return this.db
      .query(`SELECT COUNT(*) as totalCalls, COALESCE(SUM(baseline_usd), 0) as totalBaseline, COALESCE(SUM(actual_usd), 0) as totalActual, COALESCE(SUM(saved_usd), 0) as totalSaved FROM logs`)
      .get() as any;
  }
}
