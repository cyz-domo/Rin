import { cors } from "hono/cors";
import { timing } from "hono/timing";
import { authMiddleware, initContainerMiddleware, publicApiCacheMiddleware, tokenScopeMiddleware } from "./hono-middleware";
import type { RinApp } from "./app-types";

export function registerMiddlewares(app: RinApp) {
  app.use(
    "*",
    cors({
      origin: (origin) => origin,
      allowMethods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
      allowHeaders: ["content-type", "authorization", "x-csrf-token"],
      maxAge: 600,
      credentials: true,
    }),
  );

  app.use("*", timing({ totalDescription: "" }));
  app.use("*", publicApiCacheMiddleware);
  app.use("*", initContainerMiddleware);
  app.use("*", authMiddleware);
  app.use("*", tokenScopeMiddleware);
}
