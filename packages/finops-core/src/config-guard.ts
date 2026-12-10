import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, renameSync, copyFileSync, existsSync, chmodSync } from "node:fs";

function sha256(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

export interface ConfigPreview {
  targetPath: string;
  originalHash: string;
  proposedContent: string;
  proposedHash: string;
}

export class AtomicConfigGuard {
  // Bước 1: Tạo Preview & khóa hash gốc
  static createPreview(targetPath: string, transformFn: (oldContent: string) => string): ConfigPreview {
    const oldContent = existsSync(targetPath) ? readFileSync(targetPath, "utf8") : "";
    const proposedContent = transformFn(oldContent);
    return {
      targetPath,
      originalHash: sha256(oldContent),
      proposedContent,
      proposedHash: sha256(proposedContent),
    };
  }

  // Bước 2: Ghi nguyên tử có kiểm tra TOCTOU & tạo .bak
  static applyAtomic(preview: ConfigPreview): { backupPath: string } {
    const currentContent = existsSync(preview.targetPath) ? readFileSync(preview.targetPath, "utf8") : "";
    const currentHash = sha256(currentContent);

    if (currentHash !== preview.originalHash) {
      throw new Error("TOCTOU_CONFLICT: Tệp cấu hình đã bị thay đổi sau bước Preview Diff. Hủy ghi đè để bảo vệ dữ liệu.");
    }

    const backupPath = `${preview.targetPath}.bak`;
    if (existsSync(preview.targetPath)) {
      copyFileSync(preview.targetPath, backupPath);
      try { chmodSync(backupPath, 0o600); } catch {}
    }

    const tmpPath = `${preview.targetPath}.tmp.${Date.now()}`;
    writeFileSync(tmpPath, preview.proposedContent, "utf8");
    renameSync(tmpPath, preview.targetPath);

    return { backupPath };
  }

  // Bước 3: Hoàn tác an toàn (Safe Rollback - không ghi đè chỉnh sửa mới của user)
  static safeRollback(targetPath: string, expectedInstalledHash: string): void {
    const backupPath = `${targetPath}.bak`;
    if (!existsSync(backupPath)) {
      throw new Error("BACKUP_MISSING: Không tìm thấy tệp sao lưu .bak để hoàn tác.");
    }

    const currentContent = existsSync(targetPath) ? readFileSync(targetPath, "utf8") : "";
    if (sha256(currentContent) !== expectedInstalledHash) {
      throw new Error("ROLLBACK_CONFLICT: Tệp cấu hình hiện tại đã có chỉnh sửa thủ công mới. Từ chối ghi đè.");
    }

    const tmpPath = `${targetPath}.rollback.${Date.now()}`;
    copyFileSync(backupPath, tmpPath);
    renameSync(tmpPath, targetPath);
  }
}
