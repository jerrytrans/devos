import { createProxyApp } from "./proxy";
import { createWizardApp, loadConfig } from "./wizard";
import { createMcpHubApp } from "../../mcp-hub/src/index";
import { FinOpsMeter } from "../../../packages/finops-meter/src/index";

const meter = new FinOpsMeter();
const proxyApp = createProxyApp(() => loadConfig().apiKey);
const wizardApp = createWizardApp(() => meter.getSummary());
const mcpApp = createMcpHubApp();

Bun.serve({ port: 8080, fetch: proxyApp.fetch });
Bun.serve({ port: 8081, fetch: mcpApp.fetch });
Bun.serve({ port: 3333, fetch: wizardApp.fetch });

console.log("\n⚡ DEVOS v2.0 ĐÃ KHỞI ĐỘNG THÀNH CÔNG!");
console.log("👉 Giao diện Control Center: http://localhost:3333");
console.log("👉 Cổng API Proxy IDE:       http://localhost:8080/v1");
console.log("👉 Cổng Smart MCP Hub:       http://localhost:8081/mcp/tools\n");
