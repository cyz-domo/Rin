import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import type { Database } from "bun:sqlite";
import { Hono } from "hono";
import type { Variables } from "../../core/hono-types";
import { cleanupTestDB, setupTestApp } from "../../../tests/fixtures";
import { SEOService } from "../seo";

describe("SEOService", () => {
  let sqlite: Database;
  let env: Env;
  let app: Hono<{ Bindings: Env; Variables: Variables }>;

  beforeEach(async () => {
    const ctx = await setupTestApp(SEOService);
    sqlite = ctx.sqlite;
    env = ctx.env;
    app = ctx.app;

    sqlite.exec(`
      INSERT INTO users (id, username, avatar, openid) VALUES (1, 'testuser', 'avatar.png', 'gh_test');
      INSERT INTO feeds (id, title, content, summary, uid, draft, listed, created_at, updated_at) VALUES
        (1, 'Published Post', '# Heading\n\nBody text', 'Summary 1', 1, 0, 1, 1700000000, 1700000100),
        (2, 'Draft Post', 'Draft body', 'Draft summary', 1, 1, 1, 1700000200, 1700000200),
        (3, '', 'Welcome to Rin blog site', '', 1, 0, 1, 1700000300, 1700000300);
    `);
  });

  afterEach(() => {
    cleanupTestDB(sqlite);
  });

  it("includes Disallow: /cdn-cgi/ and absolute Sitemap in robots.txt", async () => {
    const res = await app.request("https://example.com/robots.txt", {}, env);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("Disallow: /cdn-cgi/");
    expect(text).toContain("Sitemap: https://example.com/sitemap.xml");
  });

  it("lists only published listed feeds in sitemap.xml", async () => {
    const res = await app.request("https://example.com/sitemap.xml", {}, env);
    expect(res.status).toBe(200);
    const xml = await res.text();
    expect(xml).toContain("<loc>https://example.com/feed/1</loc>");
    expect(xml).not.toContain("/feed/2");
  });

  it("renders crawler index HTML with links to published articles", async () => {
    const res = await app.request("https://example.com/seo/index", {}, env);
    expect(res.status).toBe(200);
    expect(res.headers.get("Vary")).toBe("User-Agent");
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    const html = await res.text();
    expect(html).toContain('<meta name="description"');
    expect(html).toContain('<link rel="canonical" href="https://example.com/">');
    expect(html).toContain('href="https://example.com/feed/1"');
    expect(html).toContain("Published Post");
    expect(html).toContain("Welcome to Rin blog site");
    expect(html).not.toContain("Untitled article");
    expect(html).not.toContain("Draft Post");
  });

  it("renders crawler article HTML with internal navigation links", async () => {
    const res = await app.request("https://example.com/seo/article/1", {}, env);
    expect(res.status).toBe(200);
    expect(res.headers.get("Vary")).toBe("User-Agent");
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    const html = await res.text();
    expect(html).toContain('<link rel="canonical" href="https://example.com/feed/1">');
    expect(html).toContain('href="https://example.com/"');
    expect(html).toContain('href="https://example.com/timeline"');
    expect(html).toContain("<h1>Heading</h1>");
  });

  it("falls back to content text instead of Untitled article when title is empty", async () => {
    const res = await app.request("https://example.com/seo/article/3", {}, env);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("<title>Welcome to Rin blog site</title>");
    expect(html).not.toContain("Untitled article");
  });
});
