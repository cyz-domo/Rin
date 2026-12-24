import { RinClient, type FetchLike } from "./rin-client";
import { resolveAuthConfig } from "./rin-config";

export interface CommonCliFlags {
  url?: string;
  token?: string;
  rawUrl?: boolean;
  json?: boolean;
}

export function createClientFromFlags(flags: CommonCliFlags, fetchImpl?: FetchLike): RinClient {
  const auth = resolveAuthConfig({
    url: flags.url,
    token: flags.token,
    rawUrl: flags.rawUrl,
  });
  return new RinClient({
    baseUrl: auth.url,
    token: auth.token,
    fetchImpl,
  });
}

export function printOutput(data: unknown, asJson?: boolean, humanFormatter?: (d: any) => void) {
  if (asJson) {
    console.log(JSON.stringify(data, null, 2));
    return;
  }
  if (humanFormatter) {
    humanFormatter(data);
    return;
  }
  if (typeof data === "string") {
    console.log(data);
  } else {
    console.log(JSON.stringify(data, null, 2));
  }
}

export function parseIdArg(raw: string | undefined, label = "id"): number {
  const id = Number(raw);
  if (!raw || !Number.isInteger(id) || id <= 0) {
    throw new Error(`Invalid ${label}: ${raw ?? "(missing)"}`);
  }
  return id;
}

export function parseTagsFlag(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
}

export async function requireConfirmation(actionDescription: string, yes?: boolean): Promise<void> {
  if (yes) {
    return;
  }
  if (!process.stdin.isTTY) {
    throw new Error(`Refusing "${actionDescription}" in non-interactive mode without --yes.`);
  }
  process.stdout.write(`Confirm ${actionDescription}? [y/N] `);
  const answer = await new Promise<string>((resolve) => {
    let buf = "";
    const onData = (chunk: Buffer) => {
      const text = chunk.toString("utf8");
      buf += text;
      if (text.includes("\n") || text.includes("\r")) {
        process.stdin.off("data", onData);
        process.stdin.pause();
        resolve(buf.trim().toLowerCase());
      }
    };
    process.stdin.resume();
    process.stdin.on("data", onData);
  });
  if (answer !== "y" && answer !== "yes") {
    throw new Error("Aborted by user.");
  }
}
