import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import type { Database } from "bun:sqlite";
import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { cleanupTestDB, setupTestApp } from "../../../tests/fixtures";
import { tokenScopeMiddleware } from "../../core/hono-middleware";
import { apiTokens, users } from "../../db/schema";
import { ConfigService } from "../config";
import { FeedService } from "../feed";
import { hashApiToken, TokenService } from "../tokens";

function createTokenTestApp() {
  const root = new Hono();
  root.use("*", async (c: any, next) => {
    const authHeader = c.req.header("authorization");
    const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
    if (token && token.startsWith("rin_pat_")) {
      const db = c.get("db");
      const tokenHash = await hashApiToken(token);
      const pat = await db.query.apiTokens.findFirst({
        where: eq(apiTokens.tokenHash, tokenHash),
      });
      const now = new Date();
      if (pat && !pat.revokedAt && (!pat.expiresAt || pat.expiresAt > now)) {
        const user = await db.query.users.findFirst({
          where: eq(users.id, pat.uid),
        });
        if (user) {
          c.set("uid", user.id);
          c.set("username", user.username);
          c.set("admin", user.permission === 1);
          c.set("tokenScopes", JSON.parse(pat.scopes));
        }
      } else {
        c.set("uid", undefined);
        c.set("admin", false);
      }
    }
    await next();
  });
  root.use("*", tokenScopeMiddleware);
  root.route("/tokens", TokenService());
  root.route("/feed", FeedService());
  root.route("/config", ConfigService());
  return root;
}

describe("TokenService & Agent Token Scopes", () => {
  let sqlite: Database;
  let db: any;
  let env: Env;
  let app: Hono<any>;

  beforeEach(async () => {
    const ctx = await setupTestApp(createTokenTestApp);
    sqlite = ctx.sqlite;
    db = ctx.db;
    env = ctx.env;
    app = ctx.app;

    sqlite.exec(`
      INSERT INTO users (id, username, openid, avatar, permission) VALUES
        (1, 'admin', 'admin', '', 1),
        (2, 'guest', 'gh_2', '', 0)
    `);
  });

  afterEach(() => {
    cleanupTestDB(sqlite);
  });

  it("creates, lists, revokes, and enforces scopes on rin_pat_ tokens", async () => {
    // 1. Admin creates a content-only token (no config:write, no tokens:manage)
    const createRes = await app.fetch(
      new Request("http://localhost/tokens", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer mock_token_1",
        },
        body: JSON.stringify({
          name: "Agent Content Token",
          scopes: ["content:read", "content:write", "media:write"],
          expiresInDays: 30,
        }),
      }),
      env,
    );
    expect(createRes.status).toBe(200);
    const created = (await createRes.json()) as { token: string; record: any };
    expect(created.token.startsWith("rin_pat_")).toBe(true);
    expect(created.record.name).toBe("Agent Content Token");
    expect(created.record.scopes).toEqual(["content:read", "content:write", "media:write"]);

    // 2. Listing tokens never exposes raw token or tokenHash
    const listRes = await app.fetch(
      new Request("http://localhost/tokens", {
        headers: { Authorization: "Bearer mock_token_1" },
      }),
      env,
    );
    expect(listRes.status).toBe(200);
    const list = (await listRes.json()) as any[];
    expect(list.length).toBe(1);
    expect(list[0].tokenHash).toBeUndefined();
    expect(list[0].token).toBeUndefined();

    // 3. PAT can create a post (content:write)
    const postRes = await app.fetch(
      new Request("http://localhost/feed", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${created.token}`,
        },
        body: JSON.stringify({
          title: "PAT Post",
          content: "Created with scoped PAT",
          draft: false,
          listed: true,
          tags: ["pat"],
        }),
      }),
      env,
    );
    expect(postRes.status).toBe(200);

    // 4. PAT cannot modify config (missing config:write) or manage tokens (missing tokens:manage)
    const configRes = await app.fetch(
      new Request("http://localhost/config/client", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${created.token}`,
        },
        body: JSON.stringify({ "site.name": "Hacked" }),
      }),
      env,
    );
    expect(configRes.status).toBe(403);

    const tokenListWithPat = await app.fetch(
      new Request("http://localhost/tokens", {
        headers: { Authorization: `Bearer ${created.token}` },
      }),
      env,
    );
    expect(tokenListWithPat.status).toBe(403);

    // 4.5. Admin can update token scopes online (e.g. downgrade to read-only)
    const patchRes = await app.fetch(
      new Request(`http://localhost/tokens/${created.record.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer mock_token_1",
        },
        body: JSON.stringify({ scopes: ["content:read"] }),
      }),
      env,
    );
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as any;
    expect(patched.scopes).toEqual(["content:read"]);

    const writeAfterDowngrade = await app.fetch(
      new Request("http://localhost/feed", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${created.token}`,
        },
        body: JSON.stringify({
          title: "Should Fail ReadOnly",
          content: "No write scope",
          draft: false,
          listed: true,
          tags: [],
        }),
      }),
      env,
    );
    expect(writeAfterDowngrade.status).toBe(403);

    // 5. Revoking the token immediately blocks it
    const revokeRes = await app.fetch(
      new Request(`http://localhost/tokens/${created.record.id}/revoke`, {
        method: "POST",
        headers: { Authorization: "Bearer mock_token_1" },
      }),
      env,
    );
    expect(revokeRes.status).toBe(200);

    const afterRevokeRes = await app.fetch(
      new Request("http://localhost/feed", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${created.token}`,
        },
        body: JSON.stringify({
          title: "Should Fail",
          content: "Revoked",
          draft: false,
          listed: true,
          tags: [],
        }),
      }),
      env,
    );
    expect(afterRevokeRes.status).toBe(403);

    // 6. Delete token record
    const delRes = await app.fetch(
      new Request(`http://localhost/tokens/${created.record.id}`, {
        method: "DELETE",
        headers: { Authorization: "Bearer mock_token_1" },
      }),
      env,
    );
    expect(delRes.status).toBe(200);
    const remaining = await db.query.apiTokens.findMany();
    expect(remaining.length).toBe(0);
  });

  it("rejects expired tokens", async () => {
    const raw = "rin_pat_expired_test_123456";
    const hash = await hashApiToken(raw);
    await db.insert(apiTokens).values({
      uid: 1,
      name: "Expired",
      tokenHash: hash,
      prefix: "rin_pat_expire",
      scopes: JSON.stringify(["*"]),
      expiresAt: new Date(Date.now() - 60_000),
    });

    const res = await app.fetch(
      new Request("http://localhost/feed", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${raw}`,
        },
        body: JSON.stringify({
          title: "Expired",
          content: "Nope",
          draft: false,
          listed: true,
          tags: [],
        }),
      }),
      env,
    );
    expect(res.status).toBe(403);
  });
});
