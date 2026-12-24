export interface ParsedMarkdownPost {
  title?: string;
  alias?: string;
  summary?: string;
  tags?: string[];
  draft?: boolean;
  listed?: boolean;
  createdAt?: string;
  content: string;
}

const ALLOWED_IMAGE_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
  ".svg",
  ".avif",
]);

function isWithinDirectory(targetPath: string, baseDir: string, sep: string): boolean {
  const normBase = baseDir.endsWith(sep) ? baseDir : baseDir + sep;
  if (process.platform === "win32") {
    return targetPath.toLowerCase().startsWith(normBase.toLowerCase());
  }
  return targetPath.startsWith(normBase);
}

/**
 * Find local image references in Markdown (`![alt](path)`) and replace them
 * using the provided uploader callback.
 * Enforces image extensions and restricts paths to `baseDir` unless `allowOutsideImages` is true.
 */
export async function resolveMarkdownLocalImages(
  content: string,
  baseDir: string,
  uploadFile: (resolvedPath: string) => Promise<string>,
  options?: { allowOutsideImages?: boolean },
): Promise<string> {
  const { existsSync } = await import("node:fs");
  const { extname, isAbsolute, resolve, sep } = await import("node:path");
  const resolvedBaseDir = resolve(baseDir);
  const imageRegex = /!\[([^\]]*)\]\(([^)\s]+(?:\s+"[^"]*")?)\)/g;
  const replacements = new Map<string, string>();
  const matches = [...content.matchAll(imageRegex)];

  for (const match of matches) {
    const rawTarget = match[2].trim();
    const spaceIdx = rawTarget.search(/\s+"/);
    const rawPath = spaceIdx >= 0 ? rawTarget.slice(0, spaceIdx) : rawTarget;
    if (/^(https?:\/\/|data:|\/\/)/i.test(rawPath)) {
      continue;
    }
    const cleaned = rawPath.replace(/^<|>$/g, "");
    const resolvedPath = isAbsolute(cleaned) ? resolve(cleaned) : resolve(resolvedBaseDir, cleaned);
    const ext = extname(resolvedPath).toLowerCase();
    if (!ALLOWED_IMAGE_EXTENSIONS.has(ext)) {
      throw new Error(`Blocked non-image local file upload: ${rawPath}`);
    }
    if (!options?.allowOutsideImages && !isWithinDirectory(resolvedPath, resolvedBaseDir, sep)) {
      throw new Error(
        `Blocked local image outside markdown directory (${rawPath}). Pass --allow-outside-images to override.`,
      );
    }
    if (!existsSync(resolvedPath)) {
      continue;
    }
    if (!replacements.has(rawPath)) {
      const remoteUrl = await uploadFile(resolvedPath);
      replacements.set(rawPath, remoteUrl);
    }
  }

  if (replacements.size === 0) {
    return content;
  }

  return content.replace(imageRegex, (full, alt: string, rawTarget: string) => {
    const trimmed = rawTarget.trim();
    const spaceIdx = trimmed.search(/\s+"/);
    const rawPath = spaceIdx >= 0 ? trimmed.slice(0, spaceIdx) : trimmed;
    const titleSuffix = spaceIdx >= 0 ? trimmed.slice(spaceIdx) : "";
    const uploaded = replacements.get(rawPath);
    if (!uploaded) {
      return full;
    }
    return `![${alt}](${uploaded}${titleSuffix})`;
  });
}

function stripQuotes(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseBoolean(value: string): boolean | undefined {
  const normalized = value.trim().toLowerCase();
  if (normalized === "true") return true;
  if (normalized === "false") return false;
  return undefined;
}

function parseTags(raw: string): string[] {
  const trimmed = raw.trim();
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    return trimmed
      .slice(1, -1)
      .split(",")
      .map((item) => stripQuotes(item))
      .filter(Boolean);
  }
  return trimmed
    .split(",")
    .map((item) => stripQuotes(item))
    .filter(Boolean);
}

/**
 * Parse optional YAML-style frontmatter from a Markdown file.
 * Supports title, alias, summary, tags, draft, listed, and createdAt.
 */
export function parseMarkdownWithFrontmatter(raw: string): ParsedMarkdownPost {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) {
    return { content: raw };
  }

  const [, frontmatter, body] = match;
  const result: ParsedMarkdownPost = { content: body.trimStart() };
  const lines = frontmatter.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith("#")) continue;

    const colonIndex = line.indexOf(":");
    if (colonIndex <= 0) continue;

    const key = line.slice(0, colonIndex).trim();
    const rawVal = line.slice(colonIndex + 1).trim();

    if (key === "tags") {
      if (!rawVal) {
        const listTags: string[] = [];
        while (i + 1 < lines.length && /^\s*-\s+/.test(lines[i + 1])) {
          i++;
          listTags.push(stripQuotes(lines[i].replace(/^\s*-\s+/, "")));
        }
        result.tags = listTags.filter(Boolean);
      } else {
        result.tags = parseTags(rawVal);
      }
      continue;
    }

    const val = stripQuotes(rawVal);
    if (key === "title") result.title = val;
    else if (key === "alias") result.alias = val;
    else if (key === "summary") result.summary = val;
    else if (key === "createdAt") result.createdAt = val;
    else if (key === "draft") result.draft = parseBoolean(val);
    else if (key === "listed") result.listed = parseBoolean(val);
  }

  return result;
}
