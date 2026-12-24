export type ScopeAccessLevel = "none" | "read" | "write";

interface ScopeResourceDef {
  key: string;
  title: string;
  description: string;
  readScope?: string;
  writeScope: string;
}

export const TOKEN_RESOURCE_DEFS: ScopeResourceDef[] = [
  {
    key: "content",
    title: "文章、动态、评论与友链",
    description: "Read：查看草稿与私密文章；Read & Write：发布、修改、置顶与删除内容",
    readScope: "content:read",
    writeScope: "content:write",
  },
  {
    key: "media",
    title: "媒体图床上传",
    description: "Read & Write：允许通过 CLI 上传图片到图床",
    writeScope: "media:write",
  },
  {
    key: "config",
    title: "站点配置与缓存",
    description: "Read：读取站点/服务端配置；Read & Write：修改配置与清理缓存",
    readScope: "config:read",
    writeScope: "config:write",
  },
  {
    key: "tokens",
    title: "Agent Token 管理",
    description: "Read：查看已有 Token；Read & Write：签发、修改与吊销 Token",
    readScope: "tokens:read",
    writeScope: "tokens:manage",
  },
];

export const DEFAULT_READ_SCOPES = ["content:read"];

export function getResourceLevel(scopes: string[], def: ScopeResourceDef): ScopeAccessLevel {
  if (scopes.includes("*") || scopes.includes(def.writeScope)) {
    return "write";
  }
  if (def.readScope && scopes.includes(def.readScope)) {
    return "read";
  }
  return "none";
}

export function setResourceLevel(
  scopes: string[],
  def: ScopeResourceDef,
  level: ScopeAccessLevel,
): string[] {
  const expanded = scopes.includes("*")
    ? TOKEN_RESOURCE_DEFS.map((d) => d.writeScope)
    : [...scopes];

  const filtered = expanded.filter((s) => s !== def.readScope && s !== def.writeScope && s !== "*");
  if (level === "write") {
    filtered.push(def.writeScope);
  } else if (level === "read" && def.readScope) {
    filtered.push(def.readScope);
  }
  return [...new Set(filtered)];
}

export function TokenScopeEditor({
  scopes,
  onChange,
}: {
  scopes: string[];
  onChange: (nextScopes: string[]) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      {TOKEN_RESOURCE_DEFS.map((def) => {
        const level = getResourceLevel(scopes, def);
        return (
          <div
            key={def.key}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-black/10 px-3 py-2 dark:border-white/10"
          >
            <div className="flex flex-col">
              <span className="text-xs font-medium t-primary">{def.title}</span>
              <span className="text-[11px] t-secondary">{def.description}</span>
            </div>
            <select
              value={level}
              onChange={(e) => onChange(setResourceLevel(scopes, def, e.target.value as ScopeAccessLevel))}
              className="rounded-lg border border-black/15 bg-transparent px-2.5 py-1 text-xs t-primary dark:border-white/15"
            >
              <option value="none" className="text-black">
                无权限 (No access)
              </option>
              {def.readScope && (
                <option value="read" className="text-black">
                  只读 (Read-only)
                </option>
              )}
              <option value="write" className="text-black">
                读写 (Read & write)
              </option>
            </select>
          </div>
        );
      })}
    </div>
  );
}
