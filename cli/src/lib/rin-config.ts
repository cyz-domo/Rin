import { existsSync, mkdirSync, readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export interface RinCliConfig {
  url?: string;
  token?: string;
  username?: string;
}

export function getConfigPath(): string {
  if (process.env.RIN_CONFIG_PATH) {
    return process.env.RIN_CONFIG_PATH;
  }
  return join(homedir(), ".rin", "config.json");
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
  const configPath = getConfigPath();
  if (!existsSync(configPath)) {
    return {};
  }
  try {
    const raw = readFileSync(configPath, "utf8");
    return JSON.parse(raw) as RinCliConfig;
  } catch {
    return {};
  }
}

export function saveCliConfig(config: RinCliConfig): void {
  const configPath = getConfigPath();
  const dir = dirname(configPath);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  writeFileSync(configPath, JSON.stringify(config, null, 2) + "\n", {
    encoding: "utf8",
    mode: 0o600,
  });
}

export function clearCliConfig(): void {
  const configPath = getConfigPath();
  if (existsSync(configPath)) {
    unlinkSync(configPath);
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
    throw new Error("Missing Rin site URL. Run `rin login --url <url>` or set RIN_URL.");
  }

  return {
    url: normalizeApiUrl(rawUrl, Boolean(overrides?.rawUrl)),
    token: overrides?.token || process.env.RIN_TOKEN || saved.token,
    username: process.env.RIN_USERNAME || saved.username,
  };
}
