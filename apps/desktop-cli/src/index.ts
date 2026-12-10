import { createProxyApp } from "./proxy";
import { createWizardApp, loadConfig } from "./wizard";
import { FinOpsMeter } from "../../../packages/finops-meter/src/index";

const meter = new FinOpsMeter();
const proxyApp = createProxyApp(() => loadConfig().apiKey);
const wizardApp = createWizardApp(() => meter.getSummary());

Bun.serve({ port: 8080, fetch: proxyApp.fetch });
Bun.serve({ port: 3333, fetch: wizardApp.fetch });

console.log("\n⚡ DEVOS ĐÃ KHỞI ĐỘNG THÀNH CÔNG!");
console.log("👉 Mở trình duyệt vào địa chỉ: http://localhost:3333\n");
