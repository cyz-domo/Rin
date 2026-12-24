import { parseArgs } from "node:util";
import { createClientFromFlags, printOutput } from "../lib/cli-helpers";
import type { FetchLike } from "../lib/rin-client";

export async function runTagCommand(args: string[], fetchImpl?: FetchLike) {
  const [subcommand, ...rest] = args;
  const { values, positionals } = parseArgs({
    args: rest,
    options: {
      url: { type: "string" },
      token: { type: "string" },
      "raw-url": { type: "boolean", default: false },
      json: { type: "boolean", default: false },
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

  if (subcommand === "list") {
    const tags = await client.listTags();
    printOutput(tags, asJson, (list) => {
      for (const t of list) {
        console.log(`- ${t.name} (${t.feeds ?? 0})`);
      }
    });
    return;
  }

  if (subcommand === "get") {
    const name = positionals[0];
    if (!name) throw new Error("Usage: rin tag get <name>");
    const detail = await client.getTag(name);
    printOutput(detail, asJson);
    return;
  }

  console.log("Tag commands:\n  rin tag list [--json]\n  rin tag get <name> [--json]");
}
