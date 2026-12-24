import { SearchableSelect } from "@rin/ui";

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
    title: "文章与互动内容",
    description: "Read：草稿与私密文章；Read & write：文章、动态、评论、友链",
    readScope: "content:read",
    writeScope: "content:write",
  },
  {
    key: "media",
    title: "媒体图床",
    description: "Read & write：上传图片到图床",
    writeScope: "media:write",
  },
  {
    key: "config",
    title: "站点配置与缓存",
    description: "Read：查看配置；Read & write：修改配置与清缓存",
    readScope: "config:read",
    writeScope: "config:write",
  },
  {
    key: "tokens",
    title: "Agent Token",
    description: "Read：查看列表；Read & write：签发、修改与吊销",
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
    <div className="divide-y divide-black/5 rounded-xl border border-black/5 dark:divide-white/10 dark:border-white/10">
      {TOKEN_RESOURCE_DEFS.map((def) => {
        const level = getResourceLevel(scopes, def);
        const options = [
          { value: "none", label: "No access" },
          ...(def.readScope ? [{ value: "read", label: "Read-only" }] : []),
          { value: "write", label: "Read & write" },
        ];
        return (
          <div key={def.key} className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium t-primary">{def.title}</p>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">{def.description}</p>
            </div>
            <div className="w-full shrink-0 sm:w-[10.5rem]">
              <SearchableSelect
                value={level}
                onChange={(val) => onChange(setResourceLevel(scopes, def, val as ScopeAccessLevel))}
                options={options}
                searchable={false}
                className="sm:!min-w-[10.5rem]"
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
