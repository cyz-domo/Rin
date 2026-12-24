import {
  SearchableSelect,
  SettingsBadge,
  SettingsCard,
  SettingsCardBody,
  SettingsCardHeader,
  SettingsCardRow,
  SettingsSectionTitle,
} from "@rin/ui";
import { useCallback, useEffect, useState } from "react";
import type { AgentTokenRecord } from "../api/client";
import { client } from "../app/runtime";
import { Button } from "../components/button";
import { DEFAULT_READ_SCOPES, TokenScopeEditor } from "../components/token-scope-editor";

const EXPIRY_OPTIONS = [
  { value: "7", label: "7 天" },
  { value: "30", label: "30 天" },
  { value: "90", label: "90 天" },
  { value: "365", label: "365 天" },
  { value: "never", label: "永不过期" },
];

function formatDateTime(value: string | null): string {
  if (!value) return "永不过期";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function AgentTokensSettings() {
  const [tokens, setTokens] = useState<AgentTokenRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState("Rin CLI");
  const [expiry, setExpiry] = useState("30");
  const [scopes, setScopes] = useState<string[]>(DEFAULT_READ_SCOPES);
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
        setErrorMsg("Token 列表返回格式异常，请刷新重试。");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTokens();
  }, [loadTokens]);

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
        setShowCreate(false);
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
    <div className="w-full">
      <SettingsSectionTitle title="CLI / Agent Token" />
      <SettingsCard>
        <SettingsCardRow
          header={
            <SettingsCardHeader
              title="个人访问令牌"
              description="为本地 CLI 或 AI 助手签发可按模块控制读写与随时吊销的令牌"
            />
          }
          action={
            <Button
              secondary={showCreate}
              title={showCreate ? "收起" : "新建 Token"}
              onClick={() => setShowCreate((v) => !v)}
            />
          }
        />

        {showCreate && (
          <SettingsCardBody>
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="名称（如 Rin CLI）"
                  className="min-w-[200px] flex-1 rounded-xl border border-black/10 bg-transparent px-3 py-2 text-sm t-primary focus:outline-none dark:border-white/10"
                />
                <div className="w-full shrink-0 sm:w-[9.5rem]">
                  <SearchableSelect
                    value={expiry}
                    onChange={setExpiry}
                    options={EXPIRY_OPTIONS}
                    searchable={false}
                    className="sm:!min-w-[9.5rem]"
                  />
                </div>
                <Button
                  title={creating ? "签发中..." : "生成"}
                  onClick={handleCreate}
                  disabled={creating || scopes.length === 0}
                />
              </div>

              <TokenScopeEditor scopes={scopes} onChange={setScopes} />
            </div>
          </SettingsCardBody>
        )}

        {createdToken && (
          <SettingsCardBody>
            <div className="flex flex-col gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs">
              <p className="font-medium text-emerald-700 dark:text-emerald-300">
                新 Token（仅展示一次）
              </p>
              <div className="flex items-center gap-2">
                <code className="flex-1 overflow-x-auto rounded-lg bg-black/5 px-2.5 py-1.5 font-mono text-xs dark:bg-white/10">
                  {createdToken}
                </code>
                <Button
                  secondary
                  title="复制"
                  onClick={() => navigator.clipboard.writeText(createdToken)}
                />
              </div>
            </div>
          </SettingsCardBody>
        )}

        {errorMsg && (
          <SettingsCardBody>
            <p className="text-xs text-red-500">{errorMsg}</p>
          </SettingsCardBody>
        )}

        <SettingsCardBody>
          {loading ? (
            <p className="text-sm text-neutral-500 dark:text-neutral-400">加载中...</p>
          ) : tokens.length === 0 ? (
            <p className="text-sm text-neutral-500 dark:text-neutral-400">暂无 Token</p>
          ) : (
            <div className="divide-y divide-black/5 rounded-xl border border-black/5 dark:divide-white/10 dark:border-white/10">
              {tokens.map((item) => {
                const isRevoked = Boolean(item.revokedAt);
                const isExpired = Boolean(item.expiresAt && new Date(item.expiresAt) <= new Date());
                return (
                  <div key={item.id} className="flex flex-col gap-2.5 px-4 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-col gap-1">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium t-primary">{item.name}</span>
                          <code className="rounded bg-black/5 px-1.5 py-0.5 font-mono text-xs text-neutral-500 dark:bg-white/10 dark:text-neutral-400">
                            {item.prefix}
                          </code>
                          {isRevoked ? (
                            <SettingsBadge tone="warning">已吊销</SettingsBadge>
                          ) : isExpired ? (
                            <SettingsBadge tone="warning">已过期</SettingsBadge>
                          ) : (
                            <SettingsBadge tone="success">有效</SettingsBadge>
                          )}
                        </div>
                        <div className="text-xs text-neutral-500 dark:text-neutral-400">
                          {formatDateTime(item.expiresAt)}
                          {item.lastUsedAt ? ` · ${formatDateTime(item.lastUsedAt)}` : ""}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {!isRevoked && (
                          <Button
                            secondary
                            title={editingId === item.id ? "取消" : "权限"}
                            onClick={() => (editingId === item.id ? setEditingId(null) : startEditScopes(item))}
                          />
                        )}
                        {!isRevoked && <Button secondary title="吊销" onClick={() => handleRevoke(item.id)} />}
                        <Button secondary title="删除" onClick={() => handleDelete(item.id)} />
                      </div>
                    </div>

                    {editingId === item.id && (
                      <div className="flex flex-col gap-2 pt-1">
                        <TokenScopeEditor scopes={editingScopes} onChange={setEditingScopes} />
                        <div className="flex justify-end">
                          <Button
                            title={savingEdit ? "保存中..." : "保存"}
                            onClick={() => saveEditScopes(item.id)}
                            disabled={savingEdit || editingScopes.length === 0}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </SettingsCardBody>
      </SettingsCard>
    </div>
  );
}
