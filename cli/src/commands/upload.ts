import { parseArgs } from "node:util";
import { createClientFromFlags, printOutput } from "../lib/cli-helpers";
import { logger } from "../lib/logger";
import type { FetchLike } from "../lib/rin-client";

export async function runUploadCommand(args: string[], fetchImpl?: FetchLike) {
  const { values, positionals } = parseArgs({
    args,
    options: {
      url: { type: "string" },
      token: { type: "string" },
      "raw-url": { type: "boolean", default: false },
      json: { type: "boolean", default: false },
    },
    allowPositionals: true,
    strict: false,
  });

  const filePath = positionals[0];
  if (!filePath) {
    throw new Error("Usage: rin upload <file-path> [--json]");
  }

  const client = createClientFromFlags(
    {
      url: values.url as string | undefined,
      token: values.token as string | undefined,
      rawUrl: Boolean(values["raw-url"]),
    },
    fetchImpl,
  );

  const result = await client.uploadFile(filePath);
  printOutput(result, Boolean(values.json), (res) => {
    logger.success(`Uploaded: ${res.url}`);
  });
}
