import { parseArgs } from "node:util";
import { logger } from "../lib/logger";
import { printOutput } from "../lib/cli-helpers";
import { RinClient, type FetchLike } from "../lib/rin-client";
import { clearCliConfig, loadCliConfig, normalizeApiUrl, resolveAuthConfig, saveCliConfig } from "../lib/rin-config";

export async function runLoginCommand(args: string[], fetchImpl?: FetchLike) {
  const { values } = parseArgs({
    args,
    options: {
      url: { type: "string" },
      username: { type: "string", short: "u" },
      password: { type: "string", short: "p" },
      "raw-url": { type: "boolean", default: false },
      json: { type: "boolean", default: false },
    },
    strict: false,
  });

  const saved = loadCliConfig();
  const rawUrl = (values.url as string | undefined) || process.env.RIN_URL || saved.url;
  const username = (values.username as string | undefined) || process.env.RIN_USERNAME || saved.username;
  const password = (values.password as string | undefined) || process.env.RIN_PASSWORD;

  if (!rawUrl || !username || !password) {
    throw new Error("Usage: rin login --url <site-url> --username <user> --password <pass> (or set RIN_URL, RIN_USERNAME, RIN_PASSWORD)");
  }

  const baseUrl = normalizeApiUrl(rawUrl, Boolean(values["raw-url"]));
  const client = new RinClient({ baseUrl, fetchImpl });
  const result = await client.login(username, password);

  saveCliConfig({
    url: baseUrl,
    token: result.token,
    username: result.user.username,
  });

  printOutput(
    {
      success: true,
      url: baseUrl,
      user: result.user,
    },
    Boolean(values.json),
    () => {
      logger.success(`Logged in as ${result.user.username} (${baseUrl})`);
    },
  );
}

export async function runLogoutCommand(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      json: { type: "boolean", default: false },
    },
    strict: false,
  });
  clearCliConfig();
  printOutput({ success: true }, Boolean(values.json), () => {
    logger.success("Cleared saved Rin CLI credentials.");
  });
}

export async function runWhoamiCommand(args: string[], fetchImpl?: FetchLike) {
  const { values } = parseArgs({
    args,
    options: {
      url: { type: "string" },
      token: { type: "string" },
      "raw-url": { type: "boolean", default: false },
      json: { type: "boolean", default: false },
    },
    strict: false,
  });

  const resolved = resolveAuthConfig({
    url: values.url as string | undefined,
    token: values.token as string | undefined,
    rawUrl: Boolean(values["raw-url"]),
  });
  const client = new RinClient({
    baseUrl: resolved.url,
    token: resolved.token,
    fetchImpl,
  });
  const status = await client.authStatus();

  printOutput(
    {
      url: resolved.url,
      username: resolved.username ?? null,
      hasToken: Boolean(resolved.token),
      serverAuthStatus: status,
    },
    Boolean(values.json),
    (data) => {
      console.log(`URL: ${data.url}`);
      console.log(`Username: ${data.username ?? "(not set)"}`);
      console.log(`Token: ${data.hasToken ? "configured" : "missing"}`);
      console.log(`Server auth: github=${status.github}, password=${status.password}`);
    },
  );
}
