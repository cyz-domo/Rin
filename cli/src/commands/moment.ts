import { parseArgs } from "node:util";
import { createClientFromFlags, parseIdArg, printOutput, requireConfirmation } from "../lib/cli-helpers";
import { logger } from "../lib/logger";
import type { FetchLike } from "../lib/rin-client";

function printMomentHelp() {
  console.log(`Moment commands:
  rin moment list [--page 1] [--limit 20] [--json]
  rin moment create --content "..." [--json]
  rin moment update <id> --content "..." [--json]
  rin moment delete <id> [--json]`);
}

export async function runMomentCommand(args: string[], fetchImpl?: FetchLike) {
  const [subcommand, ...rest] = args;
  if (!subcommand || subcommand === "-h" || subcommand === "--help") {
    printMomentHelp();
    return;
  }

  const { values, positionals } = parseArgs({
    args: rest,
    options: {
      url: { type: "string" },
      token: { type: "string" },
      "raw-url": { type: "boolean", default: false },
      json: { type: "boolean", default: false },
      page: { type: "string" },
      limit: { type: "string" },
      content: { type: "string", short: "c" },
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

  switch (subcommand) {
    case "list": {
      const data = await client.listMoments({
        page: values.page ? Number(values.page) : undefined,
        limit: values.limit ? Number(values.limit) : undefined,
      });
      printOutput(data, asJson, (res) => {
        console.log(`Total: ${res.size}`);
        for (const item of res.data) {
          console.log(`- [${item.id}] ${item.content}`);
        }
      });
      return;
    }

    case "create": {
      const content = (values.content as string | undefined) ?? positionals[0];
      if (!content) throw new Error("Content is required (--content)");
      const res = await client.createMoment(content);
      printOutput(res, asJson, (r) => {
        logger.success(`Moment created with ID ${r.insertedId}`);
      });
      return;
    }

    case "update": {
      const id = parseIdArg(positionals[0], "moment id");
      const content = (values.content as string | undefined) ?? positionals[1];
      if (!content) throw new Error("Content is required (--content)");
      const res = await client.updateMoment(id, content);
      printOutput({ success: true, id, message: res }, asJson, () => {
        logger.success(`Moment ${id} updated.`);
      });
      return;
    }

    case "delete": {
      const id = parseIdArg(positionals[0], "moment id");
      await requireConfirmation(`delete moment ${id}`, Boolean(values.yes));
      const res = await client.deleteMoment(id);
      printOutput({ success: true, id, message: res }, asJson, () => {
        logger.success(`Moment ${id} deleted.`);
      });
      return;
    }

    default:
      printMomentHelp();
      throw new Error(`Unknown moment subcommand: ${subcommand}`);
  }
}
