import { createProxyApp } from "./proxy";
import { createWizardApp, loadConfig } from "./wizard";
import { createMcpHubApp } from "../../mcp-hub/src/index";
import { createCloudGatewayApp } from "../../cloud-gateway/src/index";
import { FinOpsMeter } from "../../../packages/finops-meter/src/index";

const meter = new FinOpsMeter();
const proxyApp = createProxyApp(() => loadConfig().apiKey);
const wizardApp = createWizardApp(() => meter.getSummary());
const mcpApp = createMcpHubApp();
const cloudApp = createCloudGatewayApp();

Bun.serve({ port: 8080, fetch: proxyApp.fetch });
Bun.serve({ port: 8081, fetch: mcpApp.fetch });
Bun.serve({ port: 8082, fetch: cloudApp.fetch });
Bun.serve({ port: 3333, fetch: wizardApp.fetch });

console.log("\n⚡ DEVOS v3.0 (FULL ENTERPRISE SUITE) ĐÃ KHỞI ĐỘNG!");
console.log("👉 Control Center (Web UI):    http://localhost:3333");
console.log("👉 IDE Proxy (Cá nhân):        http://localhost:8080/v1");
console.log("👉 Smart MCP Hub:              http://localhost:8081/mcp/tools");
console.log("👉 Cloud & CSKH Shield API:    http://localhost:8082/enterprise/customer-chat\n");
