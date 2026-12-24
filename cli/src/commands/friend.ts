import { parseArgs } from "node:util";
import { createClientFromFlags, parseIdArg, printOutput, requireConfirmation } from "../lib/cli-helpers";
import { logger } from "../lib/logger";
import type { FetchLike } from "../lib/rin-client";

function printFriendHelp() {
  console.log(`Friend commands:
  rin friend list [--json]
  rin friend create --name "..." --desc "..." --avatar "..." --site "..." [--json]
  rin friend update <id> --name "..." --desc "..." --site "..." [--avatar "..."] [--accepted 0|1] [--sort 0] [--json]
  rin friend delete <id> [--json]`);
}

export async function runFriendCommand(args: string[], fetchImpl?: FetchLike) {
  const [subcommand, ...rest] = args;
  if (!subcommand || subcommand === "-h" || subcommand === "--help") {
    printFriendHelp();
    return;
  }

  const { values, positionals } = parseArgs({
    args: rest,
    options: {
      url: { type: "string" },
      token: { type: "string" },
      "raw-url": { type: "boolean", default: false },
      json: { type: "boolean", default: false },
      name: { type: "string" },
      desc: { type: "string" },
      avatar: { type: "string" },
      site: { type: "string" },
      accepted: { type: "string" },
      sort: { type: "string" },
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
      const data = await client.listFriends();
      printOutput(data, asJson, (res) => {
        console.log(`Friends (${res.friend_list.length}):`);
        for (const f of res.friend_list) {
          console.log(`- [${f.id}] ${f.name} (${f.url}) accepted=${f.accepted}`);
        }
      });
      return;
    }

    case "create": {
      const name = values.name as string | undefined;
      const desc = values.desc as string | undefined;
      const avatar = values.avatar as string | undefined;
      const site = values.site as string | undefined;
      if (!name || !desc || !avatar || !site) {
        throw new Error("Required flags: --name, --desc, --avatar, --site");
      }
      const res = await client.createFriend({ name, desc, avatar, url: site });
      printOutput({ success: true, message: res }, asJson, () => {
        logger.success(`Friend ${name} created.`);
      });
      return;
    }

    case "update": {
      const id = parseIdArg(positionals[0], "friend id");
      const name = values.name as string | undefined;
      const desc = values.desc as string | undefined;
      const site = values.site as string | undefined;
      if (!name || !desc || !site) {
        throw new Error("Required flags: --name, --desc, --site");
      }
      const res = await client.updateFriend(id, {
        name,
        desc,
        avatar: values.avatar as string | undefined,
        url: site,
        accepted: values.accepted !== undefined ? Number(values.accepted) : undefined,
        sort_order: values.sort !== undefined ? Number(values.sort) : undefined,
      });
      printOutput({ success: true, id, message: res }, asJson, () => {
        logger.success(`Friend ${id} updated.`);
      });
      return;
    }

    case "delete": {
      const id = parseIdArg(positionals[0], "friend id");
      await requireConfirmation(`delete friend ${id}`, Boolean(values.yes));
      const res = await client.deleteFriend(id);
      printOutput({ success: true, id, message: res }, asJson, () => {
        logger.success(`Friend ${id} deleted.`);
      });
      return;
    }

    default:
      printFriendHelp();
      throw new Error(`Unknown friend subcommand: ${subcommand}`);
  }
}
