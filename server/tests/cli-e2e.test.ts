import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import type { Database } from "bun:sqlite";
import { cleanupTestDB, setupTestApp } from "./fixtures";
import { PasswordAuthService } from "../src/services/auth";
import { CommentService } from "../src/services/comments";
import { ConfigService } from "../src/services/config";
import { FeedService, SearchService } from "../src/services/feed";
import { FriendService } from "../src/services/friends";
import { MomentsService } from "../src/services/moments";
import { TagService } from "../src/services/tag";
import { parseMarkdownWithFrontmatter, resolveMarkdownLocalImages } from "../../cli/src/lib/markdown";
import type { FetchLike } from "../../cli/src/lib/rin-client";
import { loadCliConfig, normalizeApiUrl } from "../../cli/src/lib/rin-config";
import { runLoginCommand, runLogoutCommand, runWhoamiCommand } from "../../cli/src/commands/auth";
import { runCommentCommand } from "../../cli/src/commands/comment";
import { runConfigCommand } from "../../cli/src/commands/config";
import { runFriendCommand } from "../../cli/src/commands/friend";
import { runMomentCommand } from "../../cli/src/commands/moment";
import { runPostCommand } from "../../cli/src/commands/post";
import { runTagCommand } from "../../cli/src/commands/tag";

function createCompositeService() {
  const root = new Hono();
  root.route("/auth", PasswordAuthService());
  root.route("/feed", FeedService());
  root.route("/search", SearchService());
  root.route("/moments", MomentsService());
  root.route("/comment", CommentService());
  root.route("/friend", FriendService());
  root.route("/tag", TagService());
  root.route("/config", ConfigService());
  return root;
}

describe("Rin CLI blog & forum management", () => {
  let sqlite: Database;
  let env: Env;
  let app: Hono<any>;
  let tempDir: string;
  let fetchImpl: FetchLike;
  const originalConfigPath = process.env.RIN_CONFIG_PATH;
  const originalLog = console.log;

  beforeEach(async () => {
    tempDir = mkdtempSync(join(tmpdir(), "rin-cli-test-"));
    process.env.RIN_CONFIG_PATH = join(tempDir, "config.json");
    process.env.RIN_DISABLE_DPAPI = "1";

    const ctx = await setupTestApp(createCompositeService, {
      ADMIN_USERNAME: "admin",
      ADMIN_PASSWORD: "secret-password",
    });
    sqlite = ctx.sqlite;
    env = ctx.env;
    app = ctx.app;

    fetchImpl = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const parsed = new URL(url);
      // Simulate Worker rewrite: strip /api prefix before passing to Hono
      parsed.pathname = parsed.pathname.replace(/^\/api(?=\/|$)/, "") || "/";
      const req = new Request(parsed.toString(), init);
      return app.fetch(req, env);
    };
  });

  afterEach(() => {
    console.log = originalLog;
    delete process.env.RIN_DISABLE_DPAPI;
    if (originalConfigPath === undefined) {
      delete process.env.RIN_CONFIG_PATH;
    } else {
      process.env.RIN_CONFIG_PATH = originalConfigPath;
    }
    cleanupTestDB(sqlite);
    rmSync(tempDir, { recursive: true, force: true });
  });

  it("normalizes API URLs properly", () => {
    expect(normalizeApiUrl("https://blog.example.com")).toBe("https://blog.example.com/api");
    expect(normalizeApiUrl("https://blog.example.com/")).toBe("https://blog.example.com/api");
    expect(normalizeApiUrl("https://blog.example.com/api")).toBe("https://blog.example.com/api");
    expect(normalizeApiUrl("http://localhost:11498", true)).toBe("http://localhost:11498");
  });

  it("parses markdown frontmatter and body", () => {
    const parsed = parseMarkdownWithFrontmatter(`---
title: "Hello Rin"
alias: hello-rin
summary: Short intro
tags: [rin, cli]
draft: false
listed: true
---

# Body Heading

Content here.`);

    expect(parsed.title).toBe("Hello Rin");
    expect(parsed.alias).toBe("hello-rin");
    expect(parsed.summary).toBe("Short intro");
    expect(parsed.tags).toEqual(["rin", "cli"]);
    expect(parsed.draft).toBe(false);
    expect(parsed.listed).toBe(true);
    expect(parsed.content).toContain("# Body Heading");
  });

  it("blocks non-image files and outside-directory paths in markdown image auto-upload", async () => {
    const postDir = join(tempDir, "posts");
    const outsideImg = join(tempDir, "outside.png");
    const insideImg = join(postDir, "inside.png");
    const secretTxt = join(postDir, "secret.txt");
    mkdtempSync(join(tempDir, "dummy"));
    await Bun.write(outsideImg, "png");
    await Bun.write(insideImg, "png");
    await Bun.write(secretTxt, "secret");

    await expect(
      resolveMarkdownLocalImages("![secret](./secret.txt)", postDir, async () => "https://cdn/x.png"),
    ).rejects.toThrow("Blocked non-image local file upload");

    await expect(
      resolveMarkdownLocalImages("![outside](../outside.png)", postDir, async () => "https://cdn/x.png"),
    ).rejects.toThrow("Blocked local image outside markdown directory");

    const allowed = await resolveMarkdownLocalImages(
      "![inside](./inside.png)",
      postDir,
      async () => "https://cdn/inside.png",
    );
    expect(allowed).toBe("![inside](https://cdn/inside.png)");
  });

  it("supports end-to-end login, article publishing, moments, comments, friends, tags, and config", async () => {
    const logs: string[] = [];
    console.log = (...args: unknown[]) => {
      logs.push(args.map((a) => String(a)).join(" "));
    };

    // 1. Login
    await runLoginCommand(
      ["--url", "https://blog.example.com", "--username", "admin", "--password", "secret-password", "--json"],
      fetchImpl,
    );
    const saved = loadCliConfig();
    expect(saved.url).toBe("https://blog.example.com/api");
    expect(saved.token).toBeTruthy();

    await runWhoamiCommand(["--json"], fetchImpl);
    const whoami = JSON.parse(logs.at(-1)!);
    expect(whoami.hasToken).toBe(true);
    expect(whoami.username).toBe("admin");

    // 2. Publish article from Markdown file
    const mdPath = join(tempDir, "post.md");
    writeFileSync(
      mdPath,
      `---
title: CLI Published Post
alias: cli-published-post
tags: [cli, automation]
draft: false
listed: true
---

Hello from Rin CLI!`,
      "utf8",
    );

    await runPostCommand(["create", "--file", mdPath, "--json"], fetchImpl);
    const createdPost = JSON.parse(logs.at(-1)!);
    expect(createdPost.insertedId).toBeGreaterThan(0);
    const postId = createdPost.insertedId as number;

    // 3. List, get, search, update, top post
    await runPostCommand(["list", "--json"], fetchImpl);
    const postList = JSON.parse(logs.at(-1)!);
    expect(postList.size).toBe(1);
    expect(postList.data[0].title).toBe("CLI Published Post");

    await runPostCommand(["get", String(postId), "--json"], fetchImpl);
    const fetchedPost = JSON.parse(logs.at(-1)!);
    expect(fetchedPost.content).toContain("Hello from Rin CLI!");

    await runPostCommand(["search", "Published", "--json"], fetchImpl);
    const searchRes = JSON.parse(logs.at(-1)!);
    expect(searchRes.size).toBe(1);

    await runPostCommand(["update", String(postId), "--title", "CLI Updated Post", "--json"], fetchImpl);
    await runPostCommand(["top", String(postId), "--top", "1", "--json"], fetchImpl);
    await runPostCommand(["get", String(postId), "--json"], fetchImpl);
    const updatedPost = JSON.parse(logs.at(-1)!);
    expect(updatedPost.title).toBe("CLI Updated Post");
    expect(updatedPost.top).toBe(1);

    // 4. Tags
    await runTagCommand(["list", "--json"], fetchImpl);
    const tags = JSON.parse(logs.at(-1)!);
    expect(tags.some((t: any) => t.name === "cli")).toBe(true);

    // 5. Comments
    await runCommentCommand(["create", String(postId), "--content", "Great post via CLI!", "--json"], fetchImpl);
    await runCommentCommand(["list", String(postId), "--json"], fetchImpl);
    const comments = JSON.parse(logs.at(-1)!);
    expect(comments.length).toBe(1);
    expect(comments[0].content).toBe("Great post via CLI!");
    await expect(runCommentCommand(["delete", String(comments[0].id), "--json"], fetchImpl)).rejects.toThrow("--yes");
    await runCommentCommand(["delete", String(comments[0].id), "--yes", "--json"], fetchImpl);

    // 6. Moments (forum / microblog)
    await runMomentCommand(["create", "--content", "First moment from CLI", "--json"], fetchImpl);
    const createdMoment = JSON.parse(logs.at(-1)!);
    const momentId = createdMoment.insertedId as number;
    await runMomentCommand(["list", "--json"], fetchImpl);
    const momentList = JSON.parse(logs.at(-1)!);
    expect(momentList.size).toBe(1);
    await runMomentCommand(["update", String(momentId), "--content", "Edited moment", "--json"], fetchImpl);
    await runMomentCommand(["delete", String(momentId), "--yes", "--json"], fetchImpl);

    // 7. Friends
    await runFriendCommand(
      [
        "create",
        "--name",
        "Rin Friend",
        "--desc",
        "A cool blog",
        "--avatar",
        "https://example.com/avatar.png",
        "--site",
        "https://friend.example.com",
        "--json",
      ],
      fetchImpl,
    );
    await runFriendCommand(["list", "--json"], fetchImpl);
    const friends = JSON.parse(logs.at(-1)!);
    expect(friends.friend_list.length).toBe(1);
    const friendId = friends.friend_list[0].id as number;
    await runFriendCommand(
      [
        "update",
        String(friendId),
        "--name",
        "Rin Friend Updated",
        "--desc",
        "Updated desc",
        "--site",
        "https://friend.example.com",
        "--accepted",
        "1",
        "--json",
      ],
      fetchImpl,
    );
    await runFriendCommand(["delete", String(friendId), "--yes", "--json"], fetchImpl);

    // 8. Config & cache
    await expect(runConfigCommand(["set", "client", "comment.enabled", "true", "--json"], fetchImpl)).rejects.toThrow(
      "--yes",
    );
    await runConfigCommand(["set", "client", "comment.enabled", "true", "--yes", "--json"], fetchImpl);
    await runConfigCommand(["get", "client", "--json"], fetchImpl);
    await runConfigCommand(["clear-cache", "--yes", "--json"], fetchImpl);

    // 9. Delete post & logout
    await runPostCommand(["delete", String(postId), "--yes", "--json"], fetchImpl);
    await runLogoutCommand(["--json"]);
    expect(loadCliConfig()).toEqual({});
  });
});
