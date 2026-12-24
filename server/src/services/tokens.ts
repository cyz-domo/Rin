import { and, desc, eq } from "drizzle-orm";
import { Hono } from "hono";
import type { AppContext, Variables } from "../core/hono-types";
import { hasTokenScope } from "../core/hono-middleware";
import { apiTokens } from "../db/schema";
import { BadRequestError, ForbiddenError, NotFoundError } from "../errors";

export const ALLOWED_TOKEN_SCOPES = new Set([
    "content:read",
    "content:write",
    "media:write",
    "config:read",
    "config:write",
    "tokens:read",
    "tokens:manage",
    "*",
]);

export async function hashApiToken(rawToken: string): Promise<string> {
    const data = new TextEncoder().encode(rawToken);
    const hashBuffer = await crypto.subtle.digest("SHA-256", data);
    return [...new Uint8Array(hashBuffer)]
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
}

function generateRawApiToken(): string {
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
    return `rin_pat_${hex}`;
}

function sanitizeTokenRecord(row: typeof apiTokens.$inferSelect) {
    let parsedScopes: string[] = [];
    try {
        parsedScopes = JSON.parse(row.scopes);
    } catch {
        parsedScopes = [];
    }
    return {
        id: row.id,
        name: row.name,
        prefix: row.prefix,
        scopes: parsedScopes,
        expiresAt: row.expiresAt,
        lastUsedAt: row.lastUsedAt,
        revokedAt: row.revokedAt,
        createdAt: row.createdAt,
    };
}

export function TokenService(): Hono<{ Bindings: Env; Variables: Variables }> {
    const app = new Hono<{ Bindings: Env; Variables: Variables }>();

    app.use("*", async (c, next) => {
        const uid = c.get("uid");
        const admin = c.get("admin");
        if (!uid) {
            return c.text("Unauthorized", 401);
        }
        const needed = c.req.method.toUpperCase() === "GET" ? "tokens:read" : "tokens:manage";
        if (!admin || !hasTokenScope(c, needed)) {
            return c.text("Permission denied", 403);
        }
        await next();
    });

    app.get("/", async (c: AppContext) => {
        const db = c.get("db");
        const uid = c.get("uid")!;
        const rows = await db.query.apiTokens.findMany({
            where: eq(apiTokens.uid, uid),
            orderBy: [desc(apiTokens.createdAt)],
        });
        return c.json(rows.map(sanitizeTokenRecord));
    });

    app.post("/", async (c: AppContext) => {
        const db = c.get("db");
        const uid = c.get("uid")!;
        const body = (await c.req.json().catch(() => ({}))) as {
            name?: string;
            scopes?: string[];
            expiresInDays?: number | null;
        };

        const name = typeof body.name === "string" ? body.name.trim() : "";
        if (!name || name.length > 64) {
            throw new BadRequestError("Token name must be 1-64 characters");
        }

        const requestedScopes =
            Array.isArray(body.scopes) && body.scopes.length > 0
                ? body.scopes
                : ["content:read", "content:write", "media:write"];

        for (const scope of requestedScopes) {
            if (typeof scope !== "string" || !ALLOWED_TOKEN_SCOPES.has(scope)) {
                throw new BadRequestError(`Invalid scope: ${String(scope)}`);
            }
        }

        let expiresAt: Date | null = null;
        if (body.expiresInDays !== undefined && body.expiresInDays !== null) {
            const days = Number(body.expiresInDays);
            if (!Number.isFinite(days) || days <= 0 || days > 3650) {
                throw new BadRequestError("expiresInDays must be between 1 and 3650");
            }
            expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
        }

        const rawToken = generateRawApiToken();
        const tokenHash = await hashApiToken(rawToken);
        const prefix = rawToken.slice(0, 14);

        const inserted = await db
            .insert(apiTokens)
            .values({
                uid,
                name,
                tokenHash,
                prefix,
                scopes: JSON.stringify([...new Set(requestedScopes)]),
                expiresAt,
            })
            .returning();

        const record = inserted[0];
        if (!record) {
            throw new ForbiddenError("Failed to create token");
        }

        return c.json({
            token: rawToken,
            record: sanitizeTokenRecord(record),
        });
    });

    app.patch("/:id", async (c: AppContext) => {
        const db = c.get("db");
        const uid = c.get("uid")!;
        const id = Number(c.req.param("id"));
        if (!Number.isInteger(id) || id <= 0) {
            throw new BadRequestError("Invalid token id");
        }

        const existing = await db.query.apiTokens.findFirst({
            where: and(eq(apiTokens.id, id), eq(apiTokens.uid, uid)),
        });
        if (!existing) {
            throw new NotFoundError("Token not found");
        }

        const body = (await c.req.json().catch(() => ({}))) as {
            name?: string;
            scopes?: string[];
        };

        const updates: Partial<typeof apiTokens.$inferInsert> = {};
        if (body.name !== undefined) {
            const trimmed = typeof body.name === "string" ? body.name.trim() : "";
            if (!trimmed || trimmed.length > 64) {
                throw new BadRequestError("Token name must be 1-64 characters");
            }
            updates.name = trimmed;
        }
        if (body.scopes !== undefined) {
            if (!Array.isArray(body.scopes) || body.scopes.length === 0) {
                throw new BadRequestError("At least one scope is required");
            }
            for (const scope of body.scopes) {
                if (typeof scope !== "string" || !ALLOWED_TOKEN_SCOPES.has(scope)) {
                    throw new BadRequestError(`Invalid scope: ${String(scope)}`);
                }
            }
            updates.scopes = JSON.stringify([...new Set(body.scopes)]);
        }

        const updated = await db
            .update(apiTokens)
            .set(updates)
            .where(and(eq(apiTokens.id, id), eq(apiTokens.uid, uid)))
            .returning();

        return c.json(sanitizeTokenRecord(updated[0] ?? existing));
    });

    app.post("/:id/revoke", async (c: AppContext) => {
        const db = c.get("db");
        const uid = c.get("uid")!;
        const id = Number(c.req.param("id"));
        if (!Number.isInteger(id) || id <= 0) {
            throw new BadRequestError("Invalid token id");
        }

        const existing = await db.query.apiTokens.findFirst({
            where: and(eq(apiTokens.id, id), eq(apiTokens.uid, uid)),
        });
        if (!existing) {
            throw new NotFoundError("Token not found");
        }

        await db
            .update(apiTokens)
            .set({ revokedAt: new Date() })
            .where(and(eq(apiTokens.id, id), eq(apiTokens.uid, uid)));

        return c.json({ success: true });
    });

    app.delete("/:id", async (c: AppContext) => {
        const db = c.get("db");
        const uid = c.get("uid")!;
        const id = Number(c.req.param("id"));
        if (!Number.isInteger(id) || id <= 0) {
            throw new BadRequestError("Invalid token id");
        }

        const existing = await db.query.apiTokens.findFirst({
            where: and(eq(apiTokens.id, id), eq(apiTokens.uid, uid)),
        });
        if (!existing) {
            throw new NotFoundError("Token not found");
        }

        await db
            .delete(apiTokens)
            .where(and(eq(apiTokens.id, id), eq(apiTokens.uid, uid)));

        return c.json({ success: true });
    });

    return app;
}
