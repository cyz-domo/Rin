import { parseArgs } from "node:util";
import { createClientFromFlags, printOutput, requireConfirmation } from "../lib/cli-helpers";
import { logger } from "../lib/logger";
import type { FetchLike } from "../lib/rin-client";

export async function runConfigCommand(args: string[], fetchImpl?: FetchLike) {
  const [subcommand, ...rest] = args;
  const { values, positionals } = parseArgs({
    args: rest,
    options: {
      url: { type: "string" },
      token: { type: "string" },
      "raw-url": { type: "boolean", default: false },
      json: { type: "boolean", default: false },
      yes: { type: "boolean", short: "y", default: false },
    },
    allowPositionals: true,
    strict: false,
  });

  const asJson = Boolean(values.json);
  const client = createClientFromFlags(
    {
      url: values.url as string | undefined,
      token: values.token as string | undefined,
      rawUrl: Boolean(values["raw-url"]),
    },
    fetchImpl,
  );

  if (subcommand === "get") {
    const type = (positionals[0] || "client") as "client" | "server";
    if (type !== "client" && type !== "server") {
      throw new Error("Config type must be 'client' or 'server'");
    }
    const data = await client.getConfig(type);
    printOutput(data, asJson);
    return;
  }

  if (subcommand === "set") {
    const type = positionals[0] as "client" | "server";
    const key = positionals[1];
    const rawValue = positionals[2];
    if ((type !== "client" && type !== "server") || !key || rawValue === undefined) {
      throw new Error("Usage: rin config set <client|server> <key> <value>");
    }
    let parsedValue: unknown = rawValue;
    if (rawValue === "true") parsedValue = true;
    else if (rawValue === "false") parsedValue = false;
    else if (/^-?\d+(\.\d+)?$/.test(rawValue)) parsedValue = Number(rawValue);

    await requireConfirmation(`set ${type}.${key}`, Boolean(values.yes));
    const res = await client.updateConfig(type, { [key]: parsedValue });
    printOutput({ success: true, type, key, value: parsedValue, message: res }, asJson, () => {
      logger.success(`Updated ${type}.${key}`);
    });
    return;
  }

  if (subcommand === "clear-cache") {
    await requireConfirmation("clear server cache", Boolean(values.yes));
    const res = await client.clearCache();
    printOutput({ success: true, message: res }, asJson, () => {
      logger.success("Server cache cleared.");
    });
    return;
  }

  console.log(
    "Config commands:\n  rin config get <client|server> [--json]\n  rin config set <client|server> <key> <value> [--json]\n  rin config clear-cache [--json]",
  );
}
