import { logger } from "./lib/logger";
import { runLoginCommand, runLogoutCommand, runWhoamiCommand } from "./commands/auth";
import { runCommentCommand } from "./commands/comment";
import { runConfigCommand } from "./commands/config";
import { runFriendCommand } from "./commands/friend";
import { runMomentCommand } from "./commands/moment";
import { runPostCommand } from "./commands/post";
import { runTagCommand } from "./commands/tag";
import { runUploadCommand } from "./commands/upload";

export const BLOG_CLI_COMMANDS = new Set([
  "login",
  "logout",
  "whoami",
  "post",
  "moment",
  "comment",
  "friend",
  "tag",
  "upload",
  "config",
]);

export function printBlogHelp() {
  console.log(`Rin Blog CLI

Commands:
  login --url <url> --username <user> --password <pass>
  logout
  whoami
  post <list|get|search|create|update|top|delete>
  moment <list|create|update|delete>
  comment <list|create|delete>
  friend <list|create|update|delete>
  tag <list|get>
  upload <file>
  config <get|set|clear-cache>

Environment variables:
  RIN_URL          Site URL (e.g. https://blog.example.com)
  RIN_TOKEN        Saved or pre-issued JWT Bearer token
  RIN_USERNAME     Default username for login
  RIN_PASSWORD     Password for login
  RIN_CONFIG_PATH  Override config file path (default: ~/.rin/config.json)
`);
}

export async function dispatchBlogCommand(command: string, cmdArgs: string[]): Promise<boolean> {
  switch (command) {
    case "login":
      await runLoginCommand(cmdArgs);
      return true;
    case "logout":
      await runLogoutCommand(cmdArgs);
      return true;
    case "whoami":
      await runWhoamiCommand(cmdArgs);
      return true;
    case "post":
      await runPostCommand(cmdArgs);
      return true;
    case "moment":
      await runMomentCommand(cmdArgs);
      return true;
    case "comment":
      await runCommentCommand(cmdArgs);
      return true;
    case "friend":
      await runFriendCommand(cmdArgs);
      return true;
    case "tag":
      await runTagCommand(cmdArgs);
      return true;
    case "upload":
      await runUploadCommand(cmdArgs);
      return true;
    case "config":
      await runConfigCommand(cmdArgs);
      return true;
    default:
      return false;
  }
}

export async function runBlogCli(rawArgs: string[]) {
  const args = [...rawArgs];
  const commandIndex = args.findIndex((arg) => !arg.startsWith("-"));
  const command = commandIndex >= 0 ? args[commandIndex] : null;
  const cmdArgs = commandIndex >= 0 ? [...args.slice(0, commandIndex), ...args.slice(commandIndex + 1)] : args;

  if (!command || command === "help" || (commandIndex < 0 && (args.includes("-h") || args.includes("--help")))) {
    printBlogHelp();
    return;
  }

  if (args.includes("-v") || args.includes("--version")) {
    console.log("rin-cli v1.0.0");
    return;
  }

  const handled = await dispatchBlogCommand(command, cmdArgs);
  if (!handled) {
    logger.error(`Unknown command: ${command}`);
    printBlogHelp();
    throw new Error(`Unknown command: ${command}`);
  }
}
