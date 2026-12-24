import { SettingsBadge, SettingsCard, SettingsCardBody, SettingsCardHeader } from "@rin/ui";
import { useCallback, useEffect, useState } from "react";
import type { AgentTokenRecord } from "../api/client";
import { client } from "../app/runtime";
import { Button } from "../components/button";

const SCOPE_OPTIONS = [
  { value: "content:read", label: "读取草稿/私密内容 (content:read)" },
  { value: "content:write", label: "发布与管理文章/动态/评论/友链 (content:write)" },
  { value: "media:write", label: "上传图片到图床 (media:write)" },
  { value: "config:write", label: "修改站点配置与清理缓存 (config:write)" },
];

const EXPIRY_OPTIONS = [
  { value: "7", label: "7 天" },
  { value: "30", label: "30 天（推荐）" },
  { value: "90", label: "90 天" },
  { value: "365", label: "365 天" },
  { value: "never", label: "永不过期" },
];

export function AgentTokensSettings() {
  const [tokens, setTokens] = useState<AgentTokenRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("Rin CLI");
  const [expiry, setExpiry] = useState("30");
  const [scopes, setScopes] = useState<string[]>(["content:read", "content:write", "media:write"]);
  const [createdToken, setCreatedToken] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingScopes, setEditingScopes] = useState<string[]>([]);
  const [savingEdit, setSavingEdit] = useState(false);

  const loadTokens = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await client.tokens.list();
      if (error) {
        setErrorMsg(String(error.value));
      } else if (Array.isArray(data)) {
        setTokens(data);
        setErrorMsg(null);
      } else {
        setTokens([]);
        setErrorMsg("Token 列表返回格式异常，请刷新页面重试。");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTokens();
  }, [loadTokens]);

  function toggleScope(scope: string) {
    setScopes((prev) => (prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]));
  }

  async function handleCreate() {
    if (!name.trim() || scopes.length === 0) return;
    setCreating(true);
    setErrorMsg(null);
    try {
      const expiresInDays = expiry === "never" ? null : Number(expiry);
      const { data, error } = await client.tokens.create({
        name: name.trim(),
        scopes,
        expiresInDays,
      });
      if (error) {
        setErrorMsg(String(error.value));
        return;
      }
      if (data) {
        setCreatedToken(data.token);
        await loadTokens();
      }
    } finally {
      setCreating(false);
    }
  }

  async function handleRevoke(id: number) {
    await client.tokens.revoke(id);
    await loadTokens();
  }

  async function handleDelete(id: number) {
    await client.tokens.remove(id);
    await loadTokens();
  }

  function startEditScopes(item: AgentTokenRecord) {
    setEditingId(item.id);
    setEditingScopes(item.scopes);
  }

  function toggleEditScope(scope: string) {
    setEditingScopes((prev) => (prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]));
  }

  async function saveEditScopes(id: number) {
    if (editingScopes.length === 0) return;
    setSavingEdit(true);
    try {
      const { error } = await client.tokens.update(id, { scopes: editingScopes });
      if (error) {
        setErrorMsg(String(error.value));
        return;
      }
      setEditingId(null);
      await loadTokens();
    } finally {
      setSavingEdit(false);
    }
  }

  return (
    <SettingsCard>
      <SettingsCardBody>
        <SettingsCardHeader
          title="CLI / Agent Token 管理"
          description="为本地 CLI 或 AI 助手签发可随时吊销、可限制权限范围与有效期的专用 Token。"
        />

        <div className="mt-4 flex flex-col gap-3 rounded-xl border border-black/10 p-4 dark:border-white/10">
          <div className="flex flex-wrap gap-3">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Token 名称（如 Rin CLI）"
              className="min-w-[200px] flex-1 rounded-lg border border-black/15 bg-transparent px-3 py-1.5 text-sm t-primary dark:border-white/15"
            />
            <select
              value={expiry}
              onChange={(e) => setExpiry(e.target.value)}
              className="rounded-lg border border-black/15 bg-transparent px-3 py-1.5 text-sm t-primary dark:border-white/15"
            >
              {EXPIRY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value} className="text-black">
                  有效期：{opt.label}
                </option>
              ))}
            </select>
            <Button title={creating ? "签发中..." : "生成 Token"} onClick={handleCreate} disabled={creating || scopes.length === 0} />
          </div>

          <div className="flex flex-wrap gap-3 text-xs t-secondary">
            {SCOPE_OPTIONS.map((opt) => (
              <label key={opt.value} className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={scopes.includes(opt.value)}
                  onChange={() => toggleScope(opt.value)}
                />
                <span>{opt.label}</span>
              </label>
            ))}
          </div>

          {createdToken && (
            <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs">
              <p className="font-semibold text-emerald-700 dark:text-emerald-300">
                新 Token 已生成（仅展示一次，请立即复制或用于 RIN_TOKEN）：
              </p>
              <div className="mt-1.5 flex items-center gap-2">
                <code className="flex-1 overflow-x-auto rounded bg-black/10 px-2 py-1 font-mono dark:bg-white/10">
                  {createdToken}
                </code>
                <Button
                  secondary
                  title="复制"
                  onClick={() => navigator.clipboard.writeText(createdToken)}
                />
              </div>
            </div>
          )}

          {errorMsg && <p className="text-xs text-red-500">{errorMsg}</p>}
        </div>

        <div className="mt-4 flex flex-col gap-2">
          {loading ? (
            <p className="text-sm t-secondary">加载 Token 列表中...</p>
          ) : tokens.length === 0 ? (
            <p className="text-sm t-secondary">暂无已签发的 CLI / Agent Token。</p>
          ) : (
            tokens.map((item) => {
              const isRevoked = Boolean(item.revokedAt);
              const isExpired = Boolean(item.expiresAt && new Date(item.expiresAt) <= new Date());
              return (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-black/10 px-3 py-2.5 text-sm dark:border-white/10"
                >
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center gap-2">
                      <span className="font-medium t-primary">{item.name}</span>
                      <code className="rounded bg-black/5 px-1.5 py-0.5 text-xs t-secondary dark:bg-white/10">
                        {item.prefix}...
                      </code>
                      {isRevoked ? (
                        <SettingsBadge tone="warning">已吊销</SettingsBadge>
                      ) : isExpired ? (
                        <SettingsBadge tone="warning">已过期</SettingsBadge>
                      ) : (
                        <SettingsBadge tone="success">有效</SettingsBadge>
                      )}
                    </div>
                    <div className="text-xs t-secondary">
                      权限：{item.scopes.join(", ")} · 过期时间：
                      {item.expiresAt ? new Date(item.expiresAt).toLocaleString() : "永不过期"}
                      {item.lastUsedAt ? ` · 最近使用：${new Date(item.lastUsedAt).toLocaleString()}` : ""}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {!isRevoked && (
                      <Button
                        secondary
                        title={editingId === item.id ? "取消" : "编辑权限"}
                        onClick={() => (editingId === item.id ? setEditingId(null) : startEditScopes(item))}
                      />
                    )}
                    {!isRevoked && <Button secondary title="吊销" onClick={() => handleRevoke(item.id)} />}
                    <Button secondary title="删除" onClick={() => handleDelete(item.id)} />
                  </div>
                  {editingId === item.id && (
                    <div className="mt-2 flex w-full flex-wrap items-center justify-between gap-2 border-t border-black/10 pt-2 text-xs dark:border-white/10">
                      <div className="flex flex-wrap gap-3 t-secondary">
                        {SCOPE_OPTIONS.map((opt) => (
                          <label key={opt.value} className="flex cursor-pointer items-center gap-1.5">
                            <input
                              type="checkbox"
                              checked={editingScopes.includes(opt.value)}
                              onChange={() => toggleEditScope(opt.value)}
                            />
                            <span>{opt.label}</span>
                          </label>
                        ))}
                      </div>
                      <Button
                        title={savingEdit ? "保存中..." : "保存权限"}
                        onClick={() => saveEditScopes(item.id)}
                        disabled={savingEdit || editingScopes.length === 0}
                      />
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </SettingsCardBody>
    </SettingsCard>
  );
}
