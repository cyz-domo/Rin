import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { printOutput } from "../lib/cli-helpers";
import { logger } from "../lib/logger";
import { RinClient, type FetchLike } from "../lib/rin-client";
import { clearCliConfig, loadCliConfig, normalizeApiUrl, resolveAuthConfig, saveCliConfig } from "../lib/rin-config";

function openInBrowser(url: string) {
  if (process.platform === "win32") {
    spawn("cmd.exe", ["/c", "start", '""', `"${url.replace(/"/g, "")}"`], {
      detached: true,
      stdio: "ignore",
      windowsVerbatimArguments: true,
    }).unref();
  } else if (process.platform === "darwin") {
    spawn("open", [url], { detached: true, stdio: "ignore" }).unref();
  } else {
    spawn("xdg-open", [url], { detached: true, stdio: "ignore" }).unref();
  }
}

async function promptHiddenPassword(promptText = "Password: "): Promise<string> {
  if (!process.stdin.isTTY) {
    throw new Error("Password required. Use --web, --password-stdin, or RIN_PASSWORD.");
  }
  process.stdout.write(promptText);
  return new Promise<string>((resolve) => {
    let input = "";
    const stdin = process.stdin;
    const wasRaw = Boolean((stdin as any).isRaw);
    if (typeof (stdin as any).setRawMode === "function") {
      (stdin as any).setRawMode(true);
    }
    stdin.resume();

    const onData = (chunk: Buffer) => {
      const str = chunk.toString("utf8");
      for (const ch of str) {
        if (ch === "\r" || ch === "\n") {
          if (typeof (stdin as any).setRawMode === "function") {
            (stdin as any).setRawMode(wasRaw);
          }
          stdin.off("data", onData);
          stdin.pause();
          process.stdout.write("\n");
          resolve(input);
          return;
        }
        if (ch === "\u0003") {
          if (typeof (stdin as any).setRawMode === "function") {
            (stdin as any).setRawMode(wasRaw);
          }
          process.stdout.write("\n");
          process.exit(1);
        }
        if (ch === "\u007f" || ch === "\b") {
          input = input.slice(0, -1);
        } else {
          input += ch;
        }
      }
    };
    stdin.on("data", onData);
  });
}

async function loginViaBrowser(siteOrigin: string, baseUrl: string, asJson: boolean) {
  const state = randomBytes(16).toString("hex");
  let resolveCallback!: (result: { token: string; username: string }) => void;
  let rejectCallback!: (err: Error) => void;
  const callbackPromise = new Promise<{ token: string; username: string }>((res, rej) => {
    resolveCallback = res;
    rejectCallback = rej;
  });

  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req) {
      const url = new URL(req.url);
      if (url.pathname !== "/callback") {
        return new Response("Not found", { status: 404 });
      }
      const receivedState = url.searchParams.get("state");
      const token = url.searchParams.get("token");
      const username = url.searchParams.get("username") || "admin";
      if (!receivedState || receivedState !== state || !token) {
        rejectCallback(new Error("Invalid OAuth/CLI callback state or missing token."));
        return new Response("<h3>授权失败：state 校验未通过或缺少 Token。</h3>", {
          status: 400,
          headers: { "Content-Type": "text/html; charset=utf-8" },
        });
      }
      resolveCallback({ token, username });
      return new Response("<h3>Rin CLI 授权成功！你可以关闭此页面返回终端。</h3>", {
        status: 200,
        headers: { "Content-Type": "text/html; charset=utf-8" },
      });
    },
  });

  const redirect = `http://127.0.0.1:${server.port}/callback`;
  const authUrl = `${siteOrigin}/cli-auth?redirect=${encodeURIComponent(redirect)}&state=${encodeURIComponent(state)}`;
  if (!asJson) {
    logger.info(`Opening browser for CLI authorization: ${authUrl}`);
  }
  openInBrowser(authUrl);

  const timeout = setTimeout(() => {
    rejectCallback(new Error("Browser login timed out after 180 seconds."));
  }, 180_000);

  try {
    const result = await callbackPromise;
    const savedMeta = saveCliConfig({
      url: baseUrl,
      token: result.token,
      username: result.username,
    });
    if (!asJson && savedMeta.isPortableFallback) {
      logger.warn(`Saved credentials to portable file ${savedMeta.path}. Do not commit it to git.`);
    }
    printOutput(
      {
        success: true,
        url: baseUrl,
        username: result.username,
        encrypted: savedMeta.encrypted,
      },
      asJson,
      () => {
        logger.success(`Authorized via browser as ${result.username} (${baseUrl})`);
      },
    );
  } finally {
    clearTimeout(timeout);
    server.stop(true);
  }
}

export async function runLoginCommand(args: string[], fetchImpl?: FetchLike) {
  const { values } = parseArgs({
    args,
    options: {
      url: { type: "string" },
      username: { type: "string", short: "u" },
      password: { type: "string", short: "p" },
      "password-stdin": { type: "boolean", default: false },
      web: { type: "boolean", default: false },
      "raw-url": { type: "boolean", default: false },
      json: { type: "boolean", default: false },
    },
    strict: false,
  });

  const asJson = Boolean(values.json);
  const saved = loadCliConfig();
  const rawUrl = (values.url as string | undefined) || process.env.RIN_URL || saved.url;
  if (!rawUrl) {
    throw new Error("Site URL is required (--url or RIN_URL).");
  }

  const baseUrl = normalizeApiUrl(rawUrl, Boolean(values["raw-url"]));
  const siteOrigin = new URL(baseUrl).origin;

  if (values.web) {
    await loginViaBrowser(siteOrigin, baseUrl, asJson);
    return;
  }

  const username = (values.username as string | undefined) || process.env.RIN_USERNAME || saved.username;
  if (!username) {
    throw new Error("Username is required (--username, RIN_USERNAME), or use --web.");
  }

  let password = values.password as string | undefined;
  if (password && !asJson) {
    logger.warn("Passing --password on the command line may leave it in shell history. Prefer --web or --password-stdin.");
  }
  if (!password && values["password-stdin"]) {
    password = readFileSync(0, "utf8").trimEnd();
  }
  if (!password) {
    password = process.env.RIN_PASSWORD || (await promptHiddenPassword());
  }

  const client = new RinClient({ baseUrl, fetchImpl });
  const result = await client.login(username, password);

  const savedMeta = saveCliConfig({
    url: baseUrl,
    token: result.token,
    username: result.user.username,
  });
  if (!asJson && savedMeta.isPortableFallback) {
    logger.warn(`Saved credentials to portable file ${savedMeta.path}. Do not commit it to git.`);
  }

  printOutput(
    {
      success: true,
      url: baseUrl,
      user: result.user,
      encrypted: savedMeta.encrypted,
    },
    asJson,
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
  let tokenValid: boolean | null = null;
  let activeUser: { id: number; username: string; permission: boolean } | null = null;
  if (resolved.token) {
    try {
      activeUser = await client.profile();
      tokenValid = true;
    } catch {
      tokenValid = false;
    }
  }

  printOutput(
    {
      url: resolved.url,
      username: activeUser?.username ?? resolved.username ?? null,
      hasToken: Boolean(resolved.token),
      tokenValid,
      serverAuthStatus: status,
    },
    Boolean(values.json),
    (data) => {
      console.log(`URL: ${data.url}`);
      console.log(`Username: ${data.username ?? "(not set)"}`);
      console.log(
        `Token: ${!data.hasToken ? "missing" : data.tokenValid ? "valid (active)" : "INVALID / REVOKED"}`,
      );
      console.log(`Server auth: github=${status.github}, password=${status.password}`);
    },
  );
}
