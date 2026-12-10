import { createProxyApp } from "./proxy";
import { createWizardApp, loadConfig } from "./wizard";
import { createMcpHubApp } from "../../mcp-hub/src/index";
import { createCloudGatewayApp } from "../../cloud-gateway/src/index";
import { FinOpsMeter } from "../../../packages/finops-meter/src/index";
import { exec } from "node:child_process";

const meter = new FinOpsMeter();
const proxyApp = createProxyApp(() => loadConfig().apiKey);
const wizardApp = createWizardApp(() => meter.getSummary());
const mcpApp = createMcpHubApp();
const cloudApp = createCloudGatewayApp();

Bun.serve({ port: 8080, fetch: proxyApp.fetch });
Bun.serve({ port: 8081, fetch: mcpApp.fetch });
Bun.serve({ port: 8082, fetch: cloudApp.fetch });
Bun.serve({ port: 3333, fetch: wizardApp.fetch });

console.log("\n⚡ DEVOS v3.0 ĐÃ SẴN SÀNG!");
console.log("👉 Control Center: http://localhost:3333\n");

// Tự động mở trình duyệt trên Windows/Mac
if (process.platform === "win32") exec("start http://localhost:3333");
