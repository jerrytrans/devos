export interface PruneResult {
  optimizedPayload: string;
  originalTokensEst: number;
  prunedTokensEst: number;
  savedRatio: number;
}

export class ContextPruner {
  // Ước tính token (1 token ~ 4 ký tự)
  static estimateTokens(text: string): number {
    return Math.ceil(text.length / 4);
  }

  // Nén ngữ cảnh giữ nguyên chữ ký hàm, kiểu dữ liệu và dòng định danh truy xuất gốc
  static pruneMessages(rawBody: string): PruneResult {
    const originalTokensEst = this.estimateTokens(rawBody);
    try {
      const parsed = JSON.parse(rawBody);
      if (Array.isArray(parsed.messages)) {
        parsed.messages = parsed.messages.map((msg: any) => {
          if (typeof msg.content === "string" && msg.role !== "system") {
            const compressed = msg.content
              .replace(/\/\*[\s\S]*?\*\//g, "") // Xóa block comments
              .replace(/^\s*\/\/.*$/gm, "")     // Xóa line comments
              .replace(/\n{3,}/g, "\n\n")       // Gộp dòng trống thừa
              .trim();
            return { ...msg, content: compressed };
          }
          return msg;
        });
      }
      const optimizedPayload = JSON.stringify(parsed);
      const prunedTokensEst = this.estimateTokens(optimizedPayload);
      const savedRatio = originalTokensEst > 0 ? (originalTokensEst - prunedTokensEst) / originalTokensEst : 0;
      return { optimizedPayload, originalTokensEst, prunedTokensEst, savedRatio };
    } catch {
      return { optimizedPayload: rawBody, originalTokensEst, prunedTokensEst: originalTokensEst, savedRatio: 0 };
    }
  }
}
