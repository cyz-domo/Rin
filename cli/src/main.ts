import { logger } from "./lib/logger";
import { dispatchBlogCommand } from "./blog-main";
import { runDbCommand } from "./commands/db";
import { runDeployCommand } from "./commands/deploy";
import { runDevCommand } from "./commands/dev";
import { runReleaseCommand } from "./commands/release";
import { runSetupDev } from "./tasks/setup-dev";
import { runSeoRender } from "./tasks/seo-render";

function printHelp() {
  console.log(`Rin CLI

Infra & Dev Commands:
  dev
  deploy
  db migrate
  db fix-top-field
  setup-dev
  release <version>
  seo-render

Blog & Forum Management Commands:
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
`);
}

export async function runCli(rawArgs: string[]) {
  const args = [...rawArgs];
  const commandIndex = args.findIndex((arg) => !arg.startsWith("-"));
  const command = commandIndex >= 0 ? args[commandIndex] : null;
  const cmdArgs = commandIndex >= 0 ? [...args.slice(0, commandIndex), ...args.slice(commandIndex + 1)] : args;

  if (!command || command === "help") {
    printHelp();
    return;
  }

  if (commandIndex < 0 && (args.includes("-h") || args.includes("--help"))) {
    printHelp();
    return;
  }

  if (args.includes("-v") || args.includes("--version")) {
    console.log("rin-cli v1.0.0");
    return;
  }

  if (await dispatchBlogCommand(command, cmdArgs)) {
    return;
  }

  switch (command) {
    case "dev":
      await runDevCommand(cmdArgs);
      return;
    case "deploy":
      await runDeployCommand(cmdArgs);
      return;
    case "db":
      await runDbCommand(cmdArgs);
      return;
    case "release":
      await runReleaseCommand(cmdArgs);
      return;
    case "setup-dev":
      await runSetupDev();
      return;
    case "seo-render":
      await runSeoRender();
      return;
    default:
      logger.error(`Unknown command: ${command}`);
      printHelp();
      throw new Error(`Unknown command: ${command}`);
  }
}
