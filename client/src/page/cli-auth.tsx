import { useContext, useMemo, useState } from "react";
import { Helmet } from "react-helmet";
import { useLocation } from "wouter";
import { client } from "../app/runtime";
import { Button } from "../components/button";
import { ProfileContext } from "../state/profile";

function isAllowedLocalhostRedirect(raw: string | null): URL | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:") return null;
    if (parsed.hostname !== "127.0.0.1" && parsed.hostname !== "localhost") return null;
    return parsed;
  } catch {
    return null;
  }
}

export function CliAuthPage() {
  const profile = useContext(ProfileContext);
  const [, setLocation] = useLocation();
  const [name, setName] = useState("Rin CLI");
  const [expiresInDays, setExpiresInDays] = useState("30");
  const [scopes, setScopes] = useState<string[]>(["content:read", "content:write", "media:write"]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const searchParams = useMemo(() => new URLSearchParams(window.location.search), []);
  const redirectUrl = useMemo(() => isAllowedLocalhostRedirect(searchParams.get("redirect")), [searchParams]);
  const state = searchParams.get("state") || "";

  function toggleScope(scope: string) {
    setScopes((prev) => (prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]));
  }

  async function handleAuthorize() {
    if (!redirectUrl || !state || !profile) return;
    setSubmitting(true);
    setError(null);
    try {
      const { data, error: apiErr } = await client.tokens.create({
        name: name.trim() || "Rin CLI",
        scopes,
        expiresInDays: expiresInDays === "never" ? null : Number(expiresInDays),
      });
      if (apiErr || !data) {
        setError(apiErr ? String(apiErr.value) : "授权失败");
        return;
      }
      const target = new URL(redirectUrl.toString());
      target.searchParams.set("token", data.token);
      target.searchParams.set("state", state);
      target.searchParams.set("username", profile.name);
      window.location.href = target.toString();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto mt-12 max-w-lg rounded-2xl border border-black/10 p-6 dark:border-white/10">
      <Helmet>
        <title>授权 Rin CLI</title>
      </Helmet>
      <h1 className="text-xl font-bold t-primary">授权本地 Rin CLI 访问</h1>

      {!redirectUrl || !state ? (
        <p className="mt-3 text-sm text-red-500">无效的本地回调地址或 state 参数，仅允许回调到本机 localhost。</p>
      ) : !profile ? (
        <div className="mt-4 flex flex-col gap-3">
          <p className="text-sm t-secondary">请先登录管理员账号，再完成 CLI 授权。</p>
          <Button
            title="前往登录"
            onClick={() => {
              sessionStorage.setItem("redirect", window.location.pathname + window.location.search);
              setLocation("/login");
            }}
          />
        </div>
      ) : !profile.permission ? (
        <p className="mt-4 text-sm text-red-500">当前账号 ({profile.name}) 不是管理员，无法签发 CLI Token。</p>
      ) : (
        <div className="mt-4 flex flex-col gap-4 text-sm">
          <p className="t-secondary">
            当前登录账号：<strong className="t-primary">{profile.name}</strong>
          </p>

          <label className="flex flex-col gap-1">
            <span className="t-secondary">Token 名称</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="rounded-lg border border-black/15 bg-transparent px-3 py-1.5 t-primary dark:border-white/15"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="t-secondary">有效期</span>
            <select
              value={expiresInDays}
              onChange={(e) => setExpiresInDays(e.target.value)}
              className="rounded-lg border border-black/15 bg-transparent px-3 py-1.5 t-primary dark:border-white/15"
            >
              <option value="7" className="text-black">7 天</option>
              <option value="30" className="text-black">30 天（推荐）</option>
              <option value="90" className="text-black">90 天</option>
              <option value="365" className="text-black">365 天</option>
              <option value="never" className="text-black">永不过期</option>
            </select>
          </label>

          <div className="flex flex-col gap-1.5">
            <span className="t-secondary">授权权限范围</span>
            {[
              { value: "content:read", label: "读取草稿/私密内容 (content:read)" },
              { value: "content:write", label: "发布与管理文章/动态/评论/友链 (content:write)" },
              { value: "media:write", label: "上传图片到图床 (media:write)" },
              { value: "config:write", label: "修改站点配置与清理缓存 (config:write)" },
            ].map((opt) => (
              <label key={opt.value} className="flex cursor-pointer items-center gap-2 text-xs t-primary">
                <input
                  type="checkbox"
                  checked={scopes.includes(opt.value)}
                  onChange={() => toggleScope(opt.value)}
                />
                <span>{opt.label}</span>
              </label>
            ))}
          </div>

          {error && <p className="text-xs text-red-500">{error}</p>}

          <div className="flex gap-3">
            <Button
              title={submitting ? "正在授权..." : "确认授权并回传 CLI"}
              onClick={handleAuthorize}
              disabled={submitting || scopes.length === 0}
            />
          </div>
        </div>
      )}
    </div>
  );
}
