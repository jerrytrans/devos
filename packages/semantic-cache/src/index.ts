import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

const RESERVED_WORDS = new Set([
  "function", "const", "let", "var", "return", "if", "else", "for", "while",
  "async", "await", "import", "export", "from", "class", "new", "try", "catch",
  "def", "print", "len", "range", "str", "int", "float", "list", "dict",
  "True", "False", "None", "true", "false", "null", "undefined", "this", "self"
]);

export function anonymizeCodeAndPrompt(text: string) {
  const symbolMap: Record<string, string> = {};
  const reverseMap: Record<string, string> = {};
  let varCounter = 1;

  const normalized = text.replace(/```[\s\S]*?```/g, (codeBlock) => {
    return codeBlock.replace(/\b[a-zA-Z_][a-zA-Z0-9_]{2,}\b/g, (identifier) => {
      if (RESERVED_WORDS.has(identifier)) return identifier;
      if (!symbolMap[identifier]) {
        const tag = `<SYM_${varCounter++}>`;
        symbolMap[identifier] = tag;
        reverseMap[tag] = identifier;
      }
      return symbolMap[identifier];
    });
  });

  let finalSkeleton = normalized.trim().replace(/\s+/g, " ");
  for (const [orig, tag] of Object.entries(symbolMap)) {
    finalSkeleton = finalSkeleton.replace(new RegExp(`\\b${orig}\\b`, "g"), tag);
  }
  return { skeleton: finalSkeleton, reverseMap };
}

export class SemanticCache {
  private db: Database;

  constructor() {
    const devosDir = join(homedir(), ".devos");
    mkdirSync(devosDir, { recursive: true });
    this.db = new Database(join(devosDir, "semantic_cache.db"));
    this.db.run(`CREATE TABLE IF NOT EXISTS pattern_cache (pattern_hash TEXT PRIMARY KEY, templated_response TEXT, hit_count INTEGER DEFAULT 0)`);
  }

  public lookup(promptText: string) {
    const { skeleton, reverseMap } = anonymizeCodeAndPrompt(promptText);
    const patternHash = createHash("sha256").update(skeleton).digest("hex");
    const row = this.db.query("SELECT templated_response, hit_count FROM pattern_cache WHERE pattern_hash = ?").get(patternHash) as any;

    if (row) {
      this.db.run("UPDATE pattern_cache SET hit_count = ? WHERE pattern_hash = ?", [row.hit_count + 1, patternHash]);
      let restored = row.templated_response;
      for (const [tag, orig] of Object.entries(reverseMap)) {
        restored = restored.replaceAll(tag, orig);
      }
      return { hit: true, response: restored, reverseMap, patternHash };
    }
    return { hit: false, reverseMap, patternHash };
  }

  public save(patternHash: string, rawResponse: string, reverseMap: Record<string, string>) {
    let templated = rawResponse;
    for (const [tag, orig] of Object.entries(reverseMap)) {
      templated = templated.replace(new RegExp(`\\b${orig}\\b`, "g"), tag);
    }
    this.db.run("INSERT OR REPLACE INTO pattern_cache (pattern_hash, templated_response, hit_count) VALUES (?, ?, 0)", [patternHash, templated]);
  }
}
