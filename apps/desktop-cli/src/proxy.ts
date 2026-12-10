import { Hono } from "hono";
import { FinOpsMeter } from "../../../packages/finops-meter/src/index";
import { SemanticCache } from "../../../packages/semantic-cache/src/index";
import { pruneCodeContext } from "../../../packages/ast-core/src/index";
import { createHash } from "node:crypto";

const meter = new FinOpsMeter();
const cache = new SemanticCache();

function selectOptimalModel(messages: any[]): string {
  const lastMsg = messages[messages.length - 1]?.content || "";
  const text = typeof lastMsg === "string" ? lastMsg : JSON.stringify(lastMsg);
  const lower = text.toLowerCase();
  const hardKeywords = ["architect", "security", "database", "kiến trúc", "bảo mật"];
  if (hardKeywords.some((kw) => lower.includes(kw)) || text.length > 12000) return "gemini-2.5-pro";
  if (text.length > 3000 || lower.includes("refactor")) return "gemini-2.5-flash";
  return "gemini-2.5-flash-lite";
}

export function createProxyApp(getApiKey: () => string) {
  const app = new Hono();

  app.post("/v1/chat/completions", async (c) => {
    const apiKey = getApiKey();
    if (!apiKey) return c.json({ error: "Chưa nhập API Key tại http://localhost:3333" }, 401);

    const body = await c.req.json();
    const messages = body.messages || [];
    const lastIdx = messages.length - 1;
    const rawContent = typeof messages[lastIdx]?.content === "string"
      ? messages[lastIdx].content
      : JSON.stringify(messages[lastIdx]?.content || "");

    // Lớp 1: Circuit Breaker
    const promptHash = createHash("sha256").update(JSON.stringify(messages.slice(-2))).digest("hex");
    if (meter.checkLoopGuard(promptHash)) {
      return c.json({ choices: [{ message: { role: "assistant", content: "🛑 [DevOS Circuit Breaker] Đã chặn vòng lặp lỗi 3 lần liên tiếp để tiết kiệm tiền." } }] });
    }

    // Lớp 2: Semantic Cache ($0)
    const cacheCheck = cache.lookup(rawContent);
    if (cacheCheck.hit && cacheCheck.response) {
      console.log("\x1b[35m⚡ [Semantic Cache HIT] Trả kết quả ngay lập tức ($0.00)\x1b[0m");
      meter.record({ routedModel: "semantic-cache", inputTokens: Math.ceil(rawContent.length / 4), outputTokens: Math.ceil(cacheCheck.response.length / 4), cacheHit: true });
      return c.json({
        id: "devos-cache-" + Date.now(),
        object: "chat.completion",
        created: Math.floor(Date.now() / 1000),
        model: "devos-semantic-cache",
        choices: [{ index: 0, message: { role: "assistant", content: cacheCheck.response }, finish_reason: "stop" }],
      });
    }

    // Lớp 3: AST Context Pruner (Cắt code thừa trước khi gửi lên Cloud)
    const { prunedText, savedChars } = pruneCodeContext(rawContent);
    if (savedChars > 0) {
      console.log(`\x1b[34m✂️ [AST Pruner] Đã cắt gọn ${savedChars} ký tự code thừa trước khi gọi AI!\x1b[0m`);
      messages[lastIdx].content = prunedText;
    }

    // Lớp 4: Smart Model Router
    const selectedModel = selectOptimalModel(messages);
    const upstreamRes = await fetch("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ ...body, messages, model: selectedModel, stream: false }),
    });

    const data = await upstreamRes.json();
    const assistantReply = data.choices?.[0]?.message?.content;
    if (assistantReply) cache.save(cacheCheck.patternHash, assistantReply, cacheCheck.reverseMap);

    // Tính tổng token gốc (bao gồm cả phần AST đã cắt) để đo chính xác tiền tiết kiệm
    const originalTokens = Math.ceil(rawContent.length / 4);
    meter.record({
      routedModel: selectedModel,
      inputTokens: Math.max(originalTokens, data.usage?.prompt_tokens || originalTokens),
      outputTokens: data.usage?.completion_tokens || 200,
    });

    return c.json(data);
  });

  return app;
}
