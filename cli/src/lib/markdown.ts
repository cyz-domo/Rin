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
