// Bộ cắt tỉa ngữ cảnh thông minh (AST Context Diet)
// Giữ nguyên chữ ký hàm, class, interface, import và nén gọn phần thân code dài
export function pruneCodeContext(promptText: string): { prunedText: string; savedChars: number } {
  let savedChars = 0;

  const prunedText = promptText.replace(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g, (fullMatch, lang, code) => {
    const lines = code.split("\n");
    // Chỉ nén các khối code dài trên 40 dòng để không làm mất chi tiết các đoạn ngắn
    if (lines.length <= 40) return fullMatch;

    const keptLines: string[] = [];
    let skippedCount = 0;

    for (const line of lines) {
      const trimmed = line.trim();
      const isStructural =
        trimmed.startsWith("import ") ||
        trimmed.startsWith("export ") ||
        trimmed.startsWith("function ") ||
        trimmed.startsWith("async function ") ||
        trimmed.startsWith("class ") ||
        trimmed.startsWith("interface ") ||
        trimmed.startsWith("type ") ||
        trimmed.startsWith("def ") ||
        trimmed.startsWith("public ") ||
        trimmed.startsWith("private ") ||
        trimmed.includes("=> {") ||
        trimmed === "}" ||
        trimmed === "};";

      if (isStructural || trimmed.startsWith("//") || trimmed.startsWith("#")) {
        if (skippedCount > 0) {
          keptLines.push(`  // ... [${skippedCount} dòng logic chi tiết đã được DevOS AST Pruner nén gọn] ...`);
          skippedCount = 0;
        }
        keptLines.push(line);
      } else if (trimmed.length > 0) {
        skippedCount++;
      }
    }

    if (skippedCount > 0) {
      keptLines.push(`  // ... [${skippedCount} dòng logic chi tiết đã được nén gọn] ...`);
    }

    const resultBlock = "```" + lang + "\n" + keptLines.join("\n") + "\n```";
    savedChars += Math.max(0, fullMatch.length - resultBlock.length);
    return resultBlock;
  });

  return { prunedText, savedChars };
}
