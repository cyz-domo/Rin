import { getApp } from "./app-instance";

const ROOT_FEED_PATTERN = /^\/(rss\.xml|atom\.xml|rss\.json|feed\.json|feed\.xml|robots\.txt|sitemap\.xml)$/;
const TRAILING_SLASH_META_PATTERN = /^\/(rss\.xml|atom\.xml|rss\.json|feed\.json|feed\.xml|robots\.txt|sitemap\.xml)\/$/;
const APP_PUBLIC_ROUTE_PATTERN = /^\/(favicon|favicon\.ico)(?:\/|$)/;
// 由 Worker 直接处理的元数据路由（sitemap / robots），需在静态资源分支之前路由到 Hono 应用
const APP_META_ROUTE_PATTERN = /^\/(sitemap\.xml|robots\.txt)$/;

function isApiRequest(pathname: string) {
  return pathname.startsWith("/api/");
}

function rewriteApiRequest(request: Request) {
  const url = new URL(request.url);
  url.pathname = url.pathname.replace(/^\/api(?=\/|$)/, "") || "/";
  return new Request(url, request);
}

function isRootFeedRequest(pathname: string) {
  return ROOT_FEED_PATTERN.test(pathname);
}

function isAppPublicRoute(pathname: string) {
  return APP_PUBLIC_ROUTE_PATTERN.test(pathname);
}

function isMetaRoute(pathname: string) {
  return APP_META_ROUTE_PATTERN.test(pathname);
}

function isStaticAssetRequest(pathname: string) {
  return /\.\w+$/.test(pathname);
}

function isPublicArticleRequest(pathname: string) {
  return /^\/feed\/[^/]+$/.test(pathname);
}

function isCrawler(request: Request) {
  const agent = request.headers.get("user-agent") || "";
  return /Googlebot|Google-InspectionTool|GoogleOther|Storebot-Google|bingbot|BingPreview|msnbot|Baiduspider|YandexBot|DuckDuckBot|Applebot|facebookexternalhit|Twitterbot|LinkedInBot/i.test(agent);
}

function isNoIndexRoute(pathname: string) {
  return /^\/(admin(?:\/|$)|login(?:\/|$)|profile(?:\/|$)|search(?:\/|$)|writing(?:\/|$)|callback(?:\/|$))/.test(pathname);
}

function withNoIndex(response: Response, pathname: string) {
  if (!isNoIndexRoute(pathname)) return response;
  const headers = new Headers(response.headers);
  headers.set("X-Robots-Tag", "noindex, follow");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

async function tryServeAsset(request: Request, env: Env) {
  if (!env.ASSETS) {
    return null;
  }

  try {
    const asset = await env.ASSETS.fetch(request);
    if (asset.status === 200) {
      const pathname = new URL(request.url).pathname;
      if (pathname.startsWith("/assets/")) {
        const headers = new Headers(asset.headers);
        headers.set("Cache-Control", "public, max-age=31536000, immutable");
        return new Response(asset.body, {
          status: asset.status,
          statusText: asset.statusText,
          headers,
        });
      }
      return asset;
    }
    if (asset.status >= 300 && asset.status < 400) {
      return asset;
    }
  } catch {}

  return null;
}

async function serveSpaEntry(request: Request, env: Env) {
  if (!env.ASSETS) {
    return null;
  }

  try {
    const url = new URL(request.url);
    const indexRequest = new Request(new URL("/", url.origin), request);
    const indexResponse = await env.ASSETS.fetch(indexRequest);
    if (indexResponse.status === 200 || (indexResponse.status >= 300 && indexResponse.status < 400)) {
      return indexResponse;
    }
  } catch {}

  return null;
}

export async function handleFetch(
  request: Request,
  env: Env,
  executionContext?: ExecutionContext,
): Promise<Response> {
  const url = new URL(request.url);
  const pathname = url.pathname;

  if (TRAILING_SLASH_META_PATTERN.test(pathname)) {
    const target = new URL(request.url);
    target.pathname = pathname.slice(0, -1);
    return Response.redirect(target.toString(), 301);
  }

  if (isRootFeedRequest(pathname)) {
    return getApp().fetch(request, env, executionContext);
  }

  if (pathname === "/" && request.method === "GET" && isCrawler(request)) {
    const indexRequest = new Request(new URL("/seo/index", url.origin), request);
    return getApp().fetch(indexRequest, env, executionContext);
  }

  if (isPublicArticleRequest(pathname) && request.method === "GET" && isCrawler(request)) {
    const articleRequest = new Request(new URL(`/seo/article/${pathname.slice("/feed/".length)}`, url.origin), request);
    return getApp().fetch(articleRequest, env);
  }

  if (isApiRequest(pathname)) {
    return getApp().fetch(rewriteApiRequest(request), env, executionContext);
  }

  if (isAppPublicRoute(pathname)) {
    return getApp().fetch(request, env, executionContext);
  }

  if (isMetaRoute(pathname)) {
    return getApp().fetch(request, env);
  }

  if (isStaticAssetRequest(pathname)) {
    const asset = await tryServeAsset(request, env);
    if (asset) {
      return asset;
    }
  }

  const indexResponse = await serveSpaEntry(request, env);
  if (indexResponse) {
    const response = withNoIndex(indexResponse, pathname);
    if (pathname === "/" || isPublicArticleRequest(pathname)) {
      const headers = new Headers(response.headers);
      headers.set("Cache-Control", "private, no-store");
      headers.append("Vary", "User-Agent");
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    }
    return response;
  }

  return new Response("Hi", { status: 200 });
}
