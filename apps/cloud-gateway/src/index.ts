import { Hono } from "hono";

const sharedTeamCache = new Map<string, string>();
const customerFaqCache = new Map<string, string>();

function zeroLlmCustomerPreFilter(text: string): string | null {
  const clean = text.trim().toLowerCase();
  if (["hi", "hello", "alo", "xin chào", "chào shop", "chào bạn"].includes(clean)) {
    return "Xin chào! Tôi là trợ lý AI của doanh nghiệp. Tôi có thể hỗ trợ gì cho bạn hôm nay?";
  }
  if (["cảm ơn", "cảm ơn shop", "ok", "thanks", "thank you"].includes(clean)) {
    return "Rất vui được hỗ trợ bạn! Nếu cần thêm thông tin, bạn cứ nhắn cho tôi nhé.";
  }
  return null;
}

function redactSensitiveData(text: string): string {
  return text
    .replace(/sk-[a-zA-Z0-9]{20,}/g, "<REDACTED_API_KEY>")
    .replace(/AIzaSy[a-zA-Z0-9_-]{30,}/g, "<REDACTED_GEMINI_KEY>")
    .replace(/\b0[3|5|7|8|9][0-9]{8}\b/g, "<REDACTED_PHONE>")
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, "<REDACTED_EMAIL>");
}

export function createCloudGatewayApp() {
  const app = new Hono();

  app.post("/team/sync-cache", async (c) => {
    const teamToken = c.req.header("X-DevOS-Team-Token");
    if (!teamToken) return c.json({ error: "Thiếu mã mời nhóm (Team Token)" }, 401);

    const { patternHash, response } = await c.req.json();
    const key = `${teamToken}:${patternHash}`;

    if (response) {
      sharedTeamCache.set(key, response);
      return c.json({ status: "saved" });
    }

    const hit = sharedTeamCache.get(key);
    return c.json({ hit: !!hit, response: hit || null });
  });

  app.post("/enterprise/customer-chat", async (c) => {
    const { message, apiKey, systemPrompt } = await c.req.json();
    const safeMessage = redactSensitiveData(String(message || ""));

    const zeroLlmReply = zeroLlmCustomerPreFilter(safeMessage);
    if (zeroLlmReply) {
      return c.json({ reply: zeroLlmReply, layer: "L1_ZERO_LLM_FILTER", costUsd: 0, savedPct: 100 });
    }

    const normalizedKey = safeMessage.toLowerCase().replace(/[?.,!]/g, "").trim();
    if (customerFaqCache.has(normalizedKey)) {
      return c.json({ reply: customerFaqCache.get(normalizedKey), layer: "L2_CONVERSATIONAL_CACHE", costUsd: 0, savedPct: 100 });
    }

    if (!apiKey) {
      return c.json({ error: "Thiếu API Key để xử lý câu hỏi mới" }, 400);
    }

    const isAngryOrComplex = /khiếu nại|lừa đảo|bực mình|hoàn tiền|hỏng|lỗi nặng|quản lý/i.test(safeMessage);
    const model = isAngryOrComplex ? "gemini-2.5-pro" : "gemini-2.5-flash-lite";

    const upstreamRes = await fetch("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: systemPrompt || "Bạn là nhân viên CSKH chuyên nghiệp, trả lời ngắn gọn, lịch sự." },
          { role: "user", content: safeMessage }
        ]
      })
    });

    const data = await upstreamRes.json();
    const reply = data.choices?.[0]?.message?.content;

    if (!upstreamRes.ok || !reply) {
      return c.json({ error: data.error?.message || "Lỗi kết nối LLM upstream" }, 502);
    }

    if (!isAngryOrComplex) {
      customerFaqCache.set(normalizedKey, reply);
    }

    return c.json({
      reply,
      layer: isAngryOrComplex ? "L3_ESCALATED_PRO" : "L3_FLASH_LITE_CASCADE",
      modelUsed: model,
      savedPct: isAngryOrComplex ? 0 : 94
    });
  });

  return app;
}

export default { fetch: createCloudGatewayApp().fetch };
