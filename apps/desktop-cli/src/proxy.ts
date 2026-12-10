import { Hono } from "hono";
import { FinOpsMeter } from "../../../packages/finops-meter/src/index";
import { SemanticCache } from "../../../packages/semantic-cache/src/index";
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
    const lastUserContent = typeof messages[messages.length - 1]?.content === "string"
      ? messages[messages.length - 1].content
      : JSON.stringify(messages[messages.length - 1]?.content || "");

    const promptHash = createHash("sha256").update(JSON.stringify(messages.slice(-2))).digest("hex");
    if (meter.checkLoopGuard(promptHash)) {
      return c.json({ choices: [{ message: { role: "assistant", content: "🛑 [DevOS Circuit Breaker] Đã chặn vòng lặp lỗi 3 lần liên tiếp để tiết kiệm tiền." } }] });
    }

    const cacheCheck = cache.lookup(lastUserContent);
    if (cacheCheck.hit && cacheCheck.response) {
      console.log("\x1b[35m⚡ [Semantic Cache HIT] Trả kết quả ngay lập tức ($0.00)\x1b[0m");
      meter.record({ routedModel: "semantic-cache", inputTokens: Math.ceil(lastUserContent.length / 4), outputTokens: Math.ceil(cacheCheck.response.length / 4), cacheHit: true });
      return c.json({
        id: "devos-cache-" + Date.now(),
        object: "chat.completion",
        created: Math.floor(Date.now() / 1000),
        model: "devos-semantic-cache",
        choices: [{ index: 0, message: { role: "assistant", content: cacheCheck.response }, finish_reason: "stop" }],
      });
    }

    const selectedModel = selectOptimalModel(messages);
    const upstreamRes = await fetch("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ ...body, model: selectedModel, stream: false }),
    });

    const data = await upstreamRes.json();
    const assistantReply = data.choices?.[0]?.message?.content;
    if (assistantReply) cache.save(cacheCheck.patternHash, assistantReply, cacheCheck.reverseMap);

    meter.record({
      routedModel: selectedModel,
      inputTokens: data.usage?.prompt_tokens || Math.ceil(JSON.stringify(messages).length / 4),
      outputTokens: data.usage?.completion_tokens || 200,
    });

    return c.json(data);
  });

  return app;
}
