// Hono middleware for Rin server
import { createMiddleware } from "hono/factory";
import { getCookie, setCookie } from "hono/cookie";
import { drizzle } from "drizzle-orm/d1";
import type { AppContext, Variables, JWTUtils, OAuth2Utils } from "./hono-types";
import { eq } from "drizzle-orm";
import { profileAsync } from "./server-timing";

// Lazy initialization container
class LazyInitContainer {
    private env: Env;
    private instances: Map<string, any> = new Map();
    private initializing: Map<string, Promise<any>> = new Map();

    constructor(env: Env) {
        this.env = env;
    }

    async get<T>(key: string, factory: () => Promise<T>): Promise<T> {
        if (this.instances.has(key)) {
            return this.instances.get(key);
        }

        if (this.initializing.has(key)) {
            return this.initializing.get(key);
        }

        const initPromise = factory().then(instance => {
            this.instances.set(key, instance);
            this.initializing.delete(key);
            return instance;
        });

        this.initializing.set(key, initPromise);
        return initPromise;
    }
}

// Create container per request
export const initContainerMiddleware = createMiddleware<{
    Bindings: Env;
    Variables: Variables;
}>(async (c, next) => {
    await profileAsync(c, "init_container", async () => {
        const container = new LazyInitContainer(c.env);

        const db = await container.get('db', async () => profileAsync(c, "init_db", async () => {
            const schema = await import('../db/schema');
            return drizzle(c.env.DB, { schema });
        }));

        const cache = await container.get('cache', async () => profileAsync(c, "init_cache", async () => {
            const { CacheImpl } = await import('../utils/cache');
            const clientConfig = await container.get('clientConfig', async () => profileAsync(c, "init_client_config", async () => {
                const { CacheImpl } = await import('../utils/cache');
                return new CacheImpl(db, c.env, "client.config");
            }));
            return new CacheImpl(db, c.env, "cache", undefined, clientConfig);
        }));

        const serverConfig = await container.get('serverConfig', async () => profileAsync(c, "init_server_config", async () => {
                const { CacheImpl } = await import('../utils/cache');
                return new CacheImpl(db, c.env, "server.config", "database");
            }));

        const clientConfig = await container.get('clientConfig', async () => profileAsync(c, "init_client_config", async () => {
                const { CacheImpl } = await import('../utils/cache');
                return new CacheImpl(db, c.env, "client.config");
            }));

        const jwt = await container.get('jwt', async () => profileAsync(c, "init_jwt", async () => {
            const { default: createJWT } = await import('../utils/jwt');
            const secret = c.env.JWT_SECRET;
            if (!secret) {
                throw new Error('JWT_SECRET is not set');
            }
            return createJWT(secret);
        }));

        let oauth2: OAuth2Utils | undefined = undefined;
        if (c.env.RIN_GITHUB_CLIENT_ID && c.env.RIN_GITHUB_CLIENT_SECRET) {
            oauth2 = await container.get('oauth2', async () => profileAsync(c, "init_oauth2", async () => {
                    const { createOAuthPlugin, GitHubProvider } = await import('../utils/oauth');
                    return createOAuthPlugin({
                        GitHub: new GitHubProvider({
                            clientId: c.env.RIN_GITHUB_CLIENT_ID,
                            clientSecret: c.env.RIN_GITHUB_CLIENT_SECRET
                        })
                    });
                }));
        }

        c.set('db', db);
        c.set('cache', cache);
        c.set('serverConfig', serverConfig);
        c.set('clientConfig', clientConfig);
        c.set('jwt', jwt);
        c.set('oauth2', oauth2);
        c.set('admin', false);
        c.set('env', c.env);
    });

    await next();
});

// Auth middleware - derive user from JWT
export const authMiddleware = createMiddleware<{
    Bindings: Env;
    Variables: Variables;
}>(async (c, next) => {
    await profileAsync(c, "auth_middleware", async () => {
        const jwt = c.get('jwt');
        const db = c.get('db');

        const token = await profileAsync(c, "auth_token", () => {
            const authHeader = c.req.header('authorization');
            if (authHeader && authHeader.startsWith('Bearer ')) {
                return authHeader.substring(7);
            }
            return getCookie(c, 'token');
        });

        if (token && token.startsWith("rin_pat_")) {
            const { apiTokens, users } = await import("../db/schema");
            const { hashApiToken } = await import("../services/tokens");
            const tokenHash = await hashApiToken(token);
            const pat = await profileAsync(c, "auth_pat_lookup", () => db.query.apiTokens.findFirst({
                where: eq(apiTokens.tokenHash, tokenHash),
            }));
            const now = new Date();
            if (pat && !pat.revokedAt && (!pat.expiresAt || pat.expiresAt > now)) {
                const user = await profileAsync(c, "auth_pat_user", () => db.query.users.findFirst({
                    where: eq(users.id, pat.uid),
                }));
                if (user) {
                    let scopes: string[] = [];
                    try {
                        scopes = JSON.parse(pat.scopes);
                    } catch {
                        scopes = [];
                    }
                    c.set('uid', user.id);
                    c.set('username', user.username);
                    c.set('admin', user.permission === 1);
                    c.set('tokenScopes', scopes);
                    try {
                        await db.update(apiTokens).set({ lastUsedAt: now }).where(eq(apiTokens.id, pat.id));
                    } catch {
                        // Best-effort lastUsedAt update
                    }
                }
            }
        } else if (token && jwt) {
            const profile = await profileAsync(c, "auth_verify", () => jwt.verify(token));
            if (profile) {
                const { users } = await import("../db/schema");
                const user = await profileAsync(c, "auth_user_lookup", () => db.query.users.findFirst({
                    where: eq(users.id, profile.id)
                }));

                if (user) {
                    c.set('uid', user.id);
                    c.set('username', user.username);
                    c.set('admin', user.permission === 1);
                }
            }
        }
    });

    await next();
});

export function hasTokenScope(c: AppContext, requiredScope: string): boolean {
    const scopes = c.get('tokenScopes');
    if (!scopes) {
        return true;
    }
    if (scopes.includes("*") || scopes.includes(requiredScope)) {
        return true;
    }
    if (requiredScope === "content:read" && scopes.includes("content:write")) {
        return true;
    }
    if (requiredScope === "config:read" && scopes.includes("config:write")) {
        return true;
    }
    if (requiredScope === "tokens:read" && scopes.includes("tokens:manage")) {
        return true;
    }
    return false;
}

export const tokenScopeMiddleware = createMiddleware<{
    Bindings: Env;
    Variables: Variables;
}>(async (c, next) => {
    const scopes = c.get('tokenScopes');
    if (!scopes) {
        await next();
        return;
    }

    const url = new URL(c.req.url);
    const path = url.pathname;
    const method = c.req.method.toUpperCase();
    const isWrite = method !== "GET" && method !== "HEAD" && method !== "OPTIONS";

    if (path.startsWith("/config")) {
        const needed = isWrite ? "config:write" : "config:read";
        if (!hasTokenScope(c, needed)) {
            return c.text(`Insufficient token scope (${needed} required)`, 403);
        }
    } else if (path.startsWith("/storage") && isWrite) {
        if (!hasTokenScope(c, "media:write")) {
            return c.text("Insufficient token scope (media:write required)", 403);
        }
    } else if (path.startsWith("/feed") && !isWrite) {
        const type = url.searchParams.get("type");
        if ((type === "draft" || type === "unlisted") && !hasTokenScope(c, "content:read")) {
            return c.text("Insufficient token scope (content:read required)", 403);
        }
    } else if (
        isWrite &&
        (path.startsWith("/feed") || path.startsWith("/moments") || path.startsWith("/comment") || path.startsWith("/friend"))
    ) {
        if (!hasTokenScope(c, "content:write")) {
            return c.text("Insufficient token scope (content:write required)", 403);
        }
    }

    await next();
});

function isPublicCacheableApiRequest(path: string, feedType: string | undefined): boolean {
    if (path === "/feed") {
        return (feedType || "normal") === "normal";
    }
    return (
        path.startsWith("/feed/") ||
        path === "/tag" ||
        path.startsWith("/tag/") ||
        path === "/friend" ||
        path === "/moments" ||
        path === "/homepage" ||
        path === "/config/client" ||
        path.startsWith("/search/")
    );
}

// Default Cache-Control policy for API responses (respects explicit route headers)
export const publicApiCacheMiddleware = createMiddleware<{
    Bindings: Env;
    Variables: Variables;
}>(async (c, next) => {
    await next();

    if (c.res.headers.has("cache-control")) {
        return;
    }

    const isAuthenticated = Boolean(c.req.header("authorization") || getCookie(c, "token"));
    if (c.req.method !== "GET" || c.res.status !== 200) {
        c.res.headers.set("Cache-Control", "no-store");
        return;
    }

    if (isAuthenticated) {
        c.res.headers.set("Cache-Control", "private, no-store");
        return;
    }

    if (isPublicCacheableApiRequest(c.req.path, c.req.query("type"))) {
        c.res.headers.set("Cache-Control", "public, max-age=30, s-maxage=120, stale-while-revalidate=600");
        return;
    }

    c.res.headers.set("Cache-Control", "private, no-store");
});

// Helper to set JWT cookie
export function setJWTCookie(c: AppContext, token: string) {
    setCookie(c, 'token', token, {
        expires: new Date(Date.now() + 1000 * 60 * 60 * 24 * 7),
        path: '/',
        httpOnly: true,
        secure: true,
        sameSite: 'Lax',
    });
}

// Helper to clear JWT cookie
export function clearJWTCookie(c: AppContext) {
    setCookie(c, 'token', '', {
        expires: new Date(0),
        path: '/',
        httpOnly: true,
        secure: true,
        sameSite: 'Lax',
    });
}
