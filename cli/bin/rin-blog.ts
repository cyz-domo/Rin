#!/usr/bin/env bun
import { logger } from "../src/lib/logger";
import { runBlogCli } from "../src/blog-main";

runBlogCli(process.argv.slice(2)).catch((error) => {
  logger.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
