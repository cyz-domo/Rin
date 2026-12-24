import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export interface RinCliConfig {
  url?: string;
  token?: string;
  encryptedToken?: string;
  username?: string;
}

function protectTokenWithDpapi(token: string): string | null {
  if (process.platform !== "win32" || process.env.RIN_DISABLE_DPAPI === "1") {
    return null;
  }
  try {
    const b64 = Buffer.from(token, "utf8").toString("base64");
    const script = [
      "Add-Type -AssemblyName System.Security;",
      `$bytes = [Convert]::FromBase64String('${b64}');`,
      "$enc = [System.Security.Cryptography.ProtectedData]::Protect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser);",
      "[Convert]::ToBase64String($enc)",
    ].join(" ");
    const out = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return out || null;
  } catch {
    return null;
  }
}

function unprotectTokenWithDpapi(encryptedToken: string): string | undefined {
  if (process.platform !== "win32") {
    return undefined;
  }
  try {
    if (!/^[A-Za-z0-9+/=]+$/.test(encryptedToken)) {
      return undefined;
    }
    const script = [
      "Add-Type -AssemblyName System.Security;",
      `$enc = [Convert]::FromBase64String('${encryptedToken}');`,
      "$dec = [System.Security.Cryptography.ProtectedData]::Unprotect($enc, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser);",
      "[System.Text.Encoding]::UTF8.GetString($dec)",
    ].join(" ");
    const out = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return out || undefined;
  } catch {
    return undefined;
  }
}

export function getConfigPath(): string {
  if (process.env.RIN_CONFIG_PATH) {
    return process.env.RIN_CONFIG_PATH;
  }
  if (process.platform === "win32") {
    const appData = process.env.APPDATA || process.env.LOCALAPPDATA;
    if (appData) {
      return join(appData, "rin", "config.json");
    }
  }
  return join(homedir(), ".rin", "config.json");
}

function getPortableConfigPath(): string {
  return join(dirname(process.execPath), ".rin-config.json");
}

function getReadableConfigPaths(): string[] {
  const primary = getConfigPath();
  if (process.env.RIN_CONFIG_PATH) {
    return [primary];
  }
  const candidates = [
    primary,
    join(homedir(), ".rin", "config.json"),
    getPortableConfigPath(),
  ];
  return [...new Set(candidates)];
}

export function normalizeApiUrl(rawUrl: string, rawMode = false): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, "");
  if (!trimmed) {
    throw new Error("API URL cannot be empty");
  }
  const parsed = new URL(trimmed);
  if (!rawMode && (parsed.pathname === "" || parsed.pathname === "/")) {
    parsed.pathname = "/api";
  }
  return parsed.toString().replace(/\/+$/, "");
}

export function loadCliConfig(): RinCliConfig {
  for (const configPath of getReadableConfigPaths()) {
    if (!existsSync(configPath)) {
      continue;
    }
    try {
      const raw = readFileSync(configPath, "utf8");
      const parsed = JSON.parse(raw) as RinCliConfig;
      if (!parsed.token && parsed.encryptedToken) {
        const decrypted = unprotectTokenWithDpapi(parsed.encryptedToken);
        if (decrypted) {
          parsed.token = decrypted;
        }
      }
      return parsed;
    } catch {
      continue;
    }
  }
  return {};
}

function writeConfigFile(configPath: string, config: RinCliConfig): void {
  const dir = dirname(configPath);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  writeFileSync(configPath, JSON.stringify(config, null, 2) + "\n", {
    encoding: "utf8",
    ...(process.platform === "win32" ? {} : { mode: 0o600 }),
  });
}

export function saveCliConfig(config: RinCliConfig): { path: string; isPortableFallback: boolean; encrypted: boolean } {
  const toStore: RinCliConfig = {
    url: config.url,
    username: config.username,
  };
  let encrypted = false;
  if (config.token) {
    const dpapi = protectTokenWithDpapi(config.token);
    if (dpapi) {
      toStore.encryptedToken = dpapi;
      encrypted = true;
    } else {
      toStore.token = config.token;
    }
  }

  const primary = getConfigPath();
  if (process.env.RIN_CONFIG_PATH) {
    writeConfigFile(primary, toStore);
    return { path: primary, isPortableFallback: false, encrypted };
  }

  const portable = getPortableConfigPath();
  const candidates = [primary, portable];
  let lastError: unknown;
  for (const candidate of candidates) {
    try {
      writeConfigFile(candidate, toStore);
      return { path: candidate, isPortableFallback: candidate === portable, encrypted };
    } catch (error: any) {
      lastError = error;
      if (error?.code === "EPERM" || error?.code === "EACCES") {
        continue;
      }
      throw error;
    }
  }
  throw lastError;
}

export function clearCliConfig(): void {
  for (const configPath of getReadableConfigPaths()) {
    if (existsSync(configPath)) {
      unlinkSync(configPath);
    }
  }
}

export interface ResolvedAuth {
  url: string;
  token?: string;
  username?: string;
}

export function resolveAuthConfig(overrides?: { url?: string; token?: string; rawUrl?: boolean }): ResolvedAuth {
  const saved = loadCliConfig();
  const rawUrl = overrides?.url || process.env.RIN_URL || saved.url;
  if (!rawUrl) {
    throw new Error("Missing Rin site URL. Run `rin login --web --url <url>` or set RIN_URL.");
  }

  return {
    url: normalizeApiUrl(rawUrl, Boolean(overrides?.rawUrl)),
    token: overrides?.token || process.env.RIN_TOKEN || saved.token,
    username: process.env.RIN_USERNAME || saved.username,
  };
}
