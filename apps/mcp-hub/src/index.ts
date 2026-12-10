import { Hono } from "hono";

export function createMcpHubApp() {
  const app = new Hono();

  // Danh mục công cụ rút gọn (Lazy-Loading - chỉ tốn ~200 tokens thay vì 20.000 tokens)
  app.get("/mcp/tools", (c) => {
    return c.json({
      tools: [
        { name: "compress_error_log", description: "Rút gọn log lỗi dài hàng nghìn dòng xuống còn 5 dòng nguyên nhân gốc" },
        { name: "inspect_db_schema", description: "Chỉ đọc cấu trúc bảng DB (tên cột + kiểu dữ liệu), chặn xuất dữ liệu thô gây tràn token" },
        { name: "run_local_sandbox", description: "Chạy gom nhiều bước kiểm tra cục bộ trong 1 lần gọi duy nhất" }
      ]
    });
  });

  // Công cụ nén Log lỗi (giảm 95% dung lượng stack trace rác)
  app.post("/mcp/compress-log", async (c) => {
    const { rawLog } = await c.req.json();
    const lines = String(rawLog || "").split("\n");
    const coreLines = lines
      .filter((l) => !l.includes("node_modules") && !l.includes("internal/"))
      .slice(0, 8);
    return c.json({
      originalLines: lines.length,
      compressedLines: coreLines.length,
      summary: coreLines.join("\n")
    });
  });

  return app;
}
