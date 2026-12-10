import { execFileSync } from "node:child_process";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

interface CachedSecret {
  iv: Buffer;
  authTag: Buffer;
  ciphertext: Buffer;
  expiresAt: number;
}

export class OsKeychain {
  private static SERVICE_PREFIX = "DevOS_Secret_";
  // Khóa mã hóa tạm thời trên RAM cho phiên làm việc hiện tại
  private static sessionKey = randomBytes(32);
  private static memCache = new Map<string, CachedSecret>();
  private static CACHE_TTL_MS = 5 * 60 * 1000; // 5 phút

  private static sealInMemory(plain: string): CachedSecret {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.sessionKey, iv);
    const ciphertext = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
    return { iv, authTag: cipher.getAuthTag(), ciphertext, expiresAt: Date.now() + this.CACHE_TTL_MS };
  }

  private static unsealFromMemory(entry: CachedSecret): string {
    const decipher = createDecipheriv("aes-256-gcm", this.sessionKey, entry.iv);
    decipher.setAuthTag(entry.authTag);
    return Buffer.concat([decipher.update(entry.ciphertext), decipher.final()]).toString("utf8");
  }

  static invalidateCache(provider?: string): void {
    if (provider) this.memCache.delete(provider);
    else this.memCache.clear();
  }

  static setSecret(provider: string, apiKey: string): void {
    const target = `${this.SERVICE_PREFIX}${provider}`;
    if (process.platform === "win32") {
      const psScript = `
        $ErrorActionPreference = 'Stop'
        Add-Type -Namespace Win32 -Name CredMan -MemberDefinition '
          [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
          public struct CREDENTIAL {
            public int Flags; public int Type; public string TargetName; public string Comment;
            public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
            public int CredentialBlobSize; public IntPtr CredentialBlob;
            public int Persist; public int AttributeCount; public IntPtr Attributes;
            public string TargetAlias; public string UserName;
          }
          [DllImport("advapi32.dll", EntryPoint = "CredWriteW", CharSet = CharSet.Unicode, SetLastError = true)]
          public static extern bool CredWrite([In] ref CREDENTIAL userCredential, [In] uint flags);
        '
        $bytes = [System.Text.Encoding]::Unicode.GetBytes($env:DEVOS_TMP_SECRET)
        $ptr = [System.Runtime.InteropServices.Marshal]::AllocHGlobal($bytes.Length)
        try {
          [System.Runtime.InteropServices.Marshal]::Copy($bytes, 0, $ptr, $bytes.Length)
          $cred = New-Object Win32.CredMan+CREDENTIAL
          $cred.Type = 1
          $cred.TargetName = "${target}"
          $cred.CredentialBlobSize = $bytes.Length
          $cred.CredentialBlob = $ptr
          $cred.Persist = 2
          $cred.UserName = "devos-local"
          if (-not [Win32.CredMan]::CredWrite([ref]$cred, 0)) { throw "CredWrite failed" }
        } finally {
          [System.Runtime.InteropServices.Marshal]::FreeHGlobal($ptr)
        }
      `;
      execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", psScript], {
        env: { ...process.env, DEVOS_TMP_SECRET: apiKey },
        stdio: "ignore",
      });
    } else if (process.platform === "darwin") {
      execFileSync("security", ["add-generic-password", "-U", "-s", target, "-a", "devos-local", "-w", apiKey], {
        stdio: "ignore",
      });
    }
    this.memCache.set(provider, this.sealInMemory(apiKey));
  }

  static getSecret(provider: string): string | null {
    const cached = this.memCache.get(provider);
    if (cached && cached.expiresAt > Date.now()) {
      return this.unsealFromMemory(cached);
    }

    const target = `${this.SERVICE_PREFIX}${provider}`;
    let secret: string | null = null;
    try {
      if (process.platform === "win32") {
        const psScript = `
          Add-Type -Namespace Win32 -Name CredManRead -MemberDefinition '
            [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
            public struct CREDENTIAL {
              public int Flags; public int Type; public string TargetName; public string Comment;
              public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
              public int CredentialBlobSize; public IntPtr CredentialBlob;
              public int Persist; public int AttributeCount; public IntPtr Attributes;
              public string TargetAlias; public string UserName;
            }
            [DllImport("advapi32.dll", EntryPoint = "CredReadW", CharSet = CharSet.Unicode, SetLastError = true)]
            public static extern bool CredRead(string target, int type, int reservedFlag, out IntPtr CredentialPtr);
            [DllImport("advapi32.dll", SetLastError = true)]
            public static extern bool CredFree([In] IntPtr cred);
          '
          $ptr = [IntPtr]::Zero
          if ([Win32.CredManRead]::CredRead("${target}", 1, 0, [ref]$ptr)) {
            $cred = [System.Runtime.InteropServices.Marshal]::PtrToStructure($ptr, [Type][Win32.CredManRead+CREDENTIAL])
            $bytes = New-Object byte[] $cred.CredentialBlobSize
            [System.Runtime.InteropServices.Marshal]::Copy($cred.CredentialBlob, $bytes, 0, $cred.CredentialBlobSize)
            [Win32.CredManRead]::CredFree($ptr) | Out-Null
            [System.Text.Encoding]::Unicode.GetString($bytes)
          }
        `;
        const out = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", psScript], {
          encoding: "utf8",
        }).trim();
        secret = out || null;
      } else if (process.platform === "darwin") {
        secret = execFileSync("security", ["find-generic-password", "-s", target, "-a", "devos-local", "-w"], {
          encoding: "utf8",
        }).trim();
      }
    } catch {
      secret = null;
    }

    // Cache cả kết quả null ngắn hạn (30s) để tránh gọi OS Keychain liên tục khi user dùng Bearer header
    this.memCache.set(provider, this.sealInMemory(secret ?? ""));
    if (!secret) {
      const entry = this.memCache.get(provider)!;
      entry.expiresAt = Date.now() + 30_000;
    }
    return secret;
  }

  static redact(text: string): string {
    return text
      .replace(/(sk-[a-zA-Z0-9_-]{10,})/g, "sk-***REDACTED***")
      .replace(/(AIza[0-9A-Za-z-_]{20,})/g, "AIza***REDACTED***")
      .replace(/(Bearer\s+)[a-zA-Z0-9._-]+/gi, "$1***REDACTED***");
  }
}
