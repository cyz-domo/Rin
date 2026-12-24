import { parseArgs } from "node:util";
import { createClientFromFlags, parseIdArg, printOutput, requireConfirmation } from "../lib/cli-helpers";
import { logger } from "../lib/logger";
import type { FetchLike } from "../lib/rin-client";

function printCommentHelp() {
  console.log(`Comment commands:
  rin comment list <feedId> [--json]
  rin comment create <feedId> --content "..." [--guest-name "..."] [--guest-email "..."] [--guest-website "..."] [--json]
  rin comment delete <commentId> [--json]`);
}

export async function runCommentCommand(args: string[], fetchImpl?: FetchLike) {
  const [subcommand, ...rest] = args;
  if (!subcommand || subcommand === "-h" || subcommand === "--help") {
    printCommentHelp();
    return;
  }

  const { values, positionals } = parseArgs({
    args: rest,
    options: {
      url: { type: "string" },
      token: { type: "string" },
      "raw-url": { type: "boolean", default: false },
      json: { type: "boolean", default: false },
      content: { type: "string", short: "c" },
      "guest-name": { type: "string" },
      "guest-email": { type: "string" },
      "guest-website": { type: "string" },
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
      const feedId = parseIdArg(positionals[0], "feed id");
      const list = await client.listComments(feedId);
      printOutput(list, asJson, (items) => {
        console.log(`Comments (${items.length}):`);
        for (const item of items) {
          const author = item.user?.username || item.guestName || "Guest";
          console.log(`- [${item.id}] ${author}: ${item.content}`);
        }
      });
      return;
    }

    case "create": {
      const feedId = parseIdArg(positionals[0], "feed id");
      const content = (values.content as string | undefined) ?? positionals[1];
      if (!content) throw new Error("Content is required (--content)");
      const res = await client.createComment(feedId, {
        content,
        guestName: values["guest-name"] as string | undefined,
        guestEmail: values["guest-email"] as string | undefined,
        guestWebsite: values["guest-website"] as string | undefined,
      });
      printOutput({ success: true, feedId, message: res }, asJson, () => {
        logger.success(`Comment posted on feed ${feedId}.`);
      });
      return;
    }

    case "delete": {
      const id = parseIdArg(positionals[0], "comment id");
      await requireConfirmation(`delete comment ${id}`, Boolean(values.yes));
      const res = await client.deleteComment(id);
      printOutput({ success: true, id, message: res }, asJson, () => {
        logger.success(`Comment ${id} deleted.`);
      });
      return;
    }

    default:
      printCommentHelp();
      throw new Error(`Unknown comment subcommand: ${subcommand}`);
  }
}
