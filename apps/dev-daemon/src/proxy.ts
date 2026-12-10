import { randomBytes, randomUUID } from "node:crypto";
import { WalBudgetLedger } from "../../../packages/finops-core/src/ledger";
import { OsKeychain } from "../../../packages/finops-core/src/keychain";
import { ContextPruner } from "../../../packages/context-indexer/src/pruner";

export interface ProxyConfig {
  port: number;
  upstreamBaseUrl: string;
  providerName: string;
  pricingVersion: string;
  defaultReserveMicroCents: number;
  optimizeByDefault?: boolean;
  sessionToken?: string;
}

export function startDevProxy(ledger: WalBudgetLedger, config: ProxyConfig) {
  const sessionToken = config.sessionToken ?? randomBytes(24).toString("hex");

  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: config.port,
    async fetch(req) {
      const tStart = performance.now();
      const url = new URL(req.url);

      if (url.pathname.startsWith("/admin")) {
        const origin = req.headers.get("origin");
        if (origin && origin !== `http://127.0.0.1:${config.port}` && origin !== `http://localhost:${config.port}`) {
          return new Response(JSON.stringify({ error: "CSRF_ORIGIN_BLOCKED" }), { status: 403 });
        }
        const auth = req.headers.get("x-devos-session");
        if (auth !== sessionToken) {
          return new Response(JSON.stringify({ error: "UNAUTHORIZED_SESSION" }), { status: 401 });
        }
        if (url.pathname === "/admin/status") {
          return Response.json({ pool: ledger.getPoolState(), optimizeByDefault: !!config.optimizeByDefault });
        }
      }

      if (url.pathname.startsWith("/v1/")) {
        const requestId = req.headers.get("x-devos-request-id") ?? `req_${randomUUID()}`;
        const taskId = req.headers.get("x-devos-task-id") ?? "default_task";
        const attemptId = req.headers.get("x-devos-attempt-id") ?? "att_1";
        const optHeader = req.headers.get("x-devos-optimize");
        const isOptimized = optHeader !== null ? optHeader === "true" : !!config.optimizeByDefault;

        try {
          ledger.reserve(requestId, taskId, attemptId, config.pricingVersion, config.defaultReserveMicroCents);
        } catch (err: any) {
          return new Response(JSON.stringify({ error: err.message }), { status: 402 });
        }

        const apiKey = OsKeychain.getSecret(config.providerName) ?? req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
        const upstreamUrl = `${config.upstreamBaseUrl}${url.pathname}${url.search}`;
        const headers = new Headers(req.headers);
        if (apiKey) headers.set("authorization", `Bearer ${apiKey}`);
        headers.delete("host");

        let rawText = req.body ? await req.text() : "";
        let tokensUsed = ContextPruner.estimateTokens(rawText);

        if (isOptimized && rawText) {
          const pruned = ContextPruner.pruneMessages(rawText);
          rawText = pruned.optimizedPayload;
          tokensUsed = pruned.prunedTokensEst;
        }

        ledger.markDispatchIntent(requestId);
        const internalOverheadMs = performance.now() - tStart;

        const abortController = new AbortController();
        req.signal.addEventListener("abort", () => abortController.abort());

        try {
          const upstreamRes = await fetch(upstreamUrl, {
            method: req.method,
            headers,
            body: rawText || undefined,
            signal: abortController.signal,
          });

          ledger.markDispatched(requestId);
          const resHeaders = new Headers(upstreamRes.headers);
          resHeaders.set("x-devos-overhead-ms", internalOverheadMs.toFixed(3));
          resHeaders.set("x-devos-tokens-sent", String(tokensUsed));

          if (!upstreamRes.body) {
            ledger.settle(requestId, tokensUsed * 100);
            return new Response(null, { status: upstreamRes.status, headers: resHeaders });
          }

          let clientCancelled = false;
          const reader = upstreamRes.body.getReader();

          const stream = new ReadableStream({
            async pull(controller) {
              try {
                const { done, value } = await reader.read();
                if (done) {
                  controller.close();
                  if (!clientCancelled) {
                    // Đơn giá giả lập: 100 micro-cents / token
                    ledger.settle(requestId, tokensUsed * 100);
                  }
                  return;
                }
                controller.enqueue(value);
              } catch (streamErr) {
                ledger.recoverAfterCrash();
                controller.error(streamErr);
              }
            },
            cancel() {
              clientCancelled = true;
              abortController.abort();
              reader.cancel().catch(() => {});
              ledger.recoverAfterCrash();
            },
          });

          return new Response(stream, { status: upstreamRes.status, headers: resHeaders });
        } catch {
          ledger.recoverAfterCrash();
          return new Response(JSON.stringify({ error: "UPSTREAM_INTERRUPTED", request_id: requestId }), { status: 502 });
        }
      }

      return new Response("Not Found", { status: 404 });
    },
  });

  return { server, sessionToken };
}
