# BẢN ĐẶC TẢ KIẾN TRÚC & HỢP ĐỒNG KỸ THUẬT: DEVOS (v7.2 - Execution-Ready Baseline)

> **Trạng thái tài liệu:** **Execution-Ready Baseline v7.2 — Core scope frozen; phased MVP execution (1A/1B); distributed-budget and sandbox guarantees gated by verification.**

**Định vị sản phẩm:** Nền tảng đo lường, kiểm soát ngân sách và tối ưu chi phí AI có kiểm chứng chất lượng cho đội ngũ phát triển phần mềm (**DevOS DevTools**), với lộ trình mở rộng sang cổng tối ưu API ứng dụng doanh nghiệp (**DevOS Production Gateway**) theo mô hình Design Partner và triển khai độc lập.

**Triết lý thiết kế:** *"Safe Defaults, Measurable Savings, Provider-Approved Integrations"* — Thiết lập nguyên tử có thể hoàn tác; tuân thủ ranh giới tích hợp của từng nhà cung cấp; mọi hiệu quả tiết kiệm đều được đối chứng bằng thực nghiệm độc lập.

---

## 1. Kết quả Nghiệm thu Giai đoạn 1 (1A + 1B) Đã Đạt Được
- **Three-Arm Evaluation (20 tác vụ × 3 lần chạy = 60 lượt):**
  - Nhánh A (Direct): `17,450 micro-cents/task` | Pass Rate `100.0%`
  - Nhánh B (Proxy Passthrough): `17,450 micro-cents/task` | Pass Rate `100.0%`
  - Nhánh C (Proxy Optimized): `8,800 micro-cents/task` | Pass Rate `100.0%`
  - **Tiết kiệm ròng:** `49.57%` (vượt ngưỡng `>= 15%`), **Non-Inferiority:** `0.00` điểm % (vượt ngưỡng `> -2.0%`).
- **Latency Benchmark Suite (Internal Proxy Overhead):**
  - `p50 = 0.751ms` | `p95 = 1.381ms` | `p99 = 2.109ms` (vượt ngưỡng `p95 < 15ms`).
- **Core Regression & Security:** Đạt 100% Test #1, #2, #6, #11, OS Keychain AES-256-GCM In-Memory Cache, Log Redaction và Loopback CSRF/Session Guard.
