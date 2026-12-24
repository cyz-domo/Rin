import { readFileSync } from "node:fs";
import { dirname } from "node:path";
import { parseArgs } from "node:util";
import { createClientFromFlags, parseIdArg, parseTagsFlag, printOutput, requireConfirmation } from "../lib/cli-helpers";
import { logger } from "../lib/logger";
import { parseMarkdownWithFrontmatter, resolveMarkdownLocalImages } from "../lib/markdown";
import type { FetchLike } from "../lib/rin-client";

function printPostHelp() {
  console.log(`Post commands:
  rin post list [--page 1] [--limit 20] [--type normal|draft|unlisted] [--json]
  rin post get <id|alias> [--json]
  rin post search <keyword> [--page 1] [--limit 20] [--json]
  rin post create [--file post.md] [--title "..."] [--content "..."] [--tags a,b] [--alias slug] [--summary "..."] [--draft] [--unlisted] [--json]
  rin post update <id> [--file post.md] [--title "..."] [--content "..."] [--tags a,b] [--alias slug] [--summary "..."] [--draft|--publish] [--listed|--unlisted] [--top 0|1] [--json]
  rin post top <id> [--top 1] [--json]
  rin post delete <id> [--json]`);
}

export async function runPostCommand(args: string[], fetchImpl?: FetchLike) {
  const [subcommand, ...rest] = args;
  if (!subcommand || subcommand === "-h" || subcommand === "--help") {
    printPostHelp();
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
      type: { type: "string" },
      file: { type: "string", short: "f" },
      title: { type: "string", short: "t" },
      content: { type: "string", short: "c" },
      summary: { type: "string", short: "s" },
      alias: { type: "string", short: "a" },
      tags: { type: "string" },
      draft: { type: "boolean" },
      publish: { type: "boolean" },
      listed: { type: "boolean" },
      unlisted: { type: "boolean" },
      top: { type: "string" },
      "created-at": { type: "string" },
      "allow-outside-images": { type: "boolean", default: false },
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
      const data = await client.listPosts({
        page: values.page ? Number(values.page) : undefined,
        limit: values.limit ? Number(values.limit) : undefined,
        type: values.type as "normal" | "draft" | "unlisted" | undefined,
      });
      printOutput(data, asJson, (res) => {
        console.log(`Total: ${res.size} (hasNext: ${res.hasNext})`);
        for (const item of res.data) {
          const tags = (item.hashtags || []).map((t: any) => `#${t.name}`).join(" ");
          console.log(`- [${item.id}] ${item.title} ${tags}`);
        }
      });
      return;
    }

    case "get": {
      const idOrAlias = positionals[0];
      if (!idOrAlias) throw new Error("Usage: rin post get <id|alias>");
      const data = await client.getPost(idOrAlias);
      printOutput(data, asJson, (post) => {
        console.log(`ID: ${post.id}`);
        console.log(`Title: ${post.title}`);
        if (post.alias) console.log(`Alias: ${post.alias}`);
        console.log(`Tags: ${(post.hashtags || []).map((t: any) => t.name).join(", ")}`);
        console.log(`---\n${post.content}`);
      });
      return;
    }

    case "search": {
      const keyword = positionals[0];
      if (!keyword) throw new Error("Usage: rin post search <keyword>");
      const data = await client.searchPosts(keyword, {
        page: values.page ? Number(values.page) : undefined,
        limit: values.limit ? Number(values.limit) : undefined,
      });
      printOutput(data, asJson, (res) => {
        console.log(`Total: ${res.size}`);
        for (const item of res.data) {
          console.log(`- [${item.id}] ${item.title}`);
        }
      });
      return;
    }

    case "create": {
      const parsedFile = values.file
        ? parseMarkdownWithFrontmatter(readFileSync(values.file as string, "utf8"))
        : undefined;
      const title = (values.title as string | undefined) ?? parsedFile?.title;
      let content = (values.content as string | undefined) ?? parsedFile?.content;
      if (!title || !content) {
        throw new Error("Both title and content are required (via --title/--content or --file frontmatter).");
      }
      if (values.file && !values.content) {
        content = await resolveMarkdownLocalImages(
          content,
          dirname(values.file as string),
          async (imgPath) => (await client.uploadFile(imgPath)).url,
          { allowOutsideImages: Boolean(values["allow-outside-images"]) },
        );
      }

      const tags =
        values.tags !== undefined
          ? parseTagsFlag(values.tags as string)
          : parsedFile?.tags ?? [];
      const draft = values.draft !== undefined ? Boolean(values.draft) : Boolean(parsedFile?.draft ?? false);
      const listed =
        values.unlisted !== undefined
          ? !Boolean(values.unlisted)
          : values.listed !== undefined
            ? Boolean(values.listed)
            : parsedFile?.listed ?? true;

      const result = await client.createPost({
        title,
        content,
        summary: (values.summary as string | undefined) ?? parsedFile?.summary,
        alias: (values.alias as string | undefined) ?? parsedFile?.alias,
        draft,
        listed,
        tags,
        createdAt: (values["created-at"] as string | undefined) ?? parsedFile?.createdAt,
      });

      printOutput(result, asJson, (res) => {
        logger.success(`Post created with ID ${res.insertedId}`);
      });
      return;
    }

    case "update": {
      const id = parseIdArg(positionals[0], "post id");
      const parsedFile = values.file
        ? parseMarkdownWithFrontmatter(readFileSync(values.file as string, "utf8"))
        : undefined;

      let listed: boolean;
      if (values.unlisted !== undefined) {
        listed = !Boolean(values.unlisted);
      } else if (values.listed !== undefined) {
        listed = Boolean(values.listed);
      } else if (parsedFile?.listed !== undefined) {
        listed = parsedFile.listed;
      } else {
        const existing = await client.getPost(id);
        listed = existing.listed === 1 || existing.listed === true;
      }

      const draft = values.publish
        ? false
        : values.draft !== undefined
          ? Boolean(values.draft)
          : parsedFile?.draft;

      let content = (values.content as string | undefined) ?? parsedFile?.content;
      if (content && values.file && !values.content) {
        content = await resolveMarkdownLocalImages(
          content,
          dirname(values.file as string),
          async (imgPath) => (await client.uploadFile(imgPath)).url,
          { allowOutsideImages: Boolean(values["allow-outside-images"]) },
        );
      }

      const res = await client.updatePost(id, {
        title: (values.title as string | undefined) ?? parsedFile?.title,
        content,
        summary: (values.summary as string | undefined) ?? parsedFile?.summary,
        alias: (values.alias as string | undefined) ?? parsedFile?.alias,
        draft,
        listed,
        tags:
          values.tags !== undefined
            ? parseTagsFlag(values.tags as string)
            : parsedFile?.tags,
        top: values.top !== undefined ? Number(values.top) : undefined,
        createdAt: (values["created-at"] as string | undefined) ?? parsedFile?.createdAt,
      });

      printOutput({ success: true, id, message: res }, asJson, () => {
        logger.success(`Post ${id} updated.`);
      });
      return;
    }

    case "top": {
      const id = parseIdArg(positionals[0], "post id");
      const top = values.top !== undefined ? Number(values.top) : 1;
      const res = await client.setPostTop(id, top);
      printOutput({ success: true, id, top, message: res }, asJson, () => {
        logger.success(`Post ${id} top=${top}.`);
      });
      return;
    }

    case "delete": {
      const id = parseIdArg(positionals[0], "post id");
      await requireConfirmation(`delete post ${id}`, Boolean(values.yes));
      const res = await client.deletePost(id);
      printOutput({ success: true, id, message: res }, asJson, () => {
        logger.success(`Post ${id} deleted.`);
      });
      return;
    }

    default:
      printPostHelp();
      throw new Error(`Unknown post subcommand: ${subcommand}`);
  }
}
