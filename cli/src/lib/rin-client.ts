import { readFileSync } from "node:fs";
import { basename } from "node:path";

export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export interface RinClientOptions {
  baseUrl: string;
  token?: string;
  fetchImpl?: FetchLike;
}

export interface LoginResult {
  success: boolean;
  token: string;
  user: {
    id: number;
    username: string;
    avatar: string;
    permission: boolean;
  };
}

export interface CreatePostInput {
  title: string;
  content: string;
  summary?: string;
  alias?: string;
  draft: boolean;
  listed: boolean;
  tags: string[];
  createdAt?: string;
}

export interface UpdatePostInput {
  title?: string;
  content?: string;
  summary?: string;
  alias?: string;
  draft?: boolean;
  listed: boolean;
  tags?: string[];
  top?: number;
  createdAt?: string;
}

export interface CreateCommentInput {
  content: string;
  guestName?: string;
  guestEmail?: string;
  guestWebsite?: string;
}

export interface CreateFriendInput {
  name: string;
  desc: string;
  avatar: string;
  url: string;
}

export interface UpdateFriendInput {
  name: string;
  desc: string;
  avatar?: string;
  url: string;
  accepted?: number;
  sort_order?: number;
}

export class RinApiError extends Error {
  status: number;
  body: unknown;

  constructor(status: number, message: string, body?: unknown) {
    super(message);
    this.name = "RinApiError";
    this.status = status;
    this.body = body;
  }
}

export class RinClient {
  private baseUrl: string;
  private token?: string;
  private fetchImpl: FetchLike;

  constructor(options: RinClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.token = options.token;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  setToken(token?: string) {
    this.token = token;
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    if (this.token && !headers.has("Authorization")) {
      headers.set("Authorization", `Bearer ${this.token}`);
    }
    if (init.body && typeof init.body === "string" && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }

    const url = `${this.baseUrl}${path.startsWith("/") ? path : `/${path}`}`;
    const res = await this.fetchImpl(url, { ...init, headers });
    const contentType = res.headers.get("content-type") || "";
    const text = await res.text();
    let parsed: unknown = text;
    if (contentType.includes("application/json") && text.length > 0) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    }

    if (!res.ok) {
      const msg =
        typeof parsed === "object" && parsed !== null && "error" in parsed
          ? String((parsed as { error: unknown }).error)
          : typeof parsed === "string" && parsed.length > 0
            ? parsed
            : `HTTP ${res.status}`;
      throw new RinApiError(res.status, `Request failed (${res.status} ${path}): ${msg}`, parsed);
    }

    return parsed as T;
  }

  // Auth
  async login(username: string, password: string): Promise<LoginResult> {
    return this.request<LoginResult>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    });
  }

  async authStatus(): Promise<{ github: boolean; password: boolean }> {
    return this.request("/auth/status");
  }

  async profile(): Promise<{ id: number; username: string; permission: boolean }> {
    return this.request("/user/profile");
  }

  // Posts (Feeds)
  async listPosts(params?: { page?: number; limit?: number; type?: "normal" | "draft" | "unlisted" }) {
    const query = new URLSearchParams();
    if (params?.page) query.set("page", String(params.page));
    if (params?.limit) query.set("limit", String(params.limit));
    if (params?.type) query.set("type", params.type);
    const qs = query.toString();
    return this.request<{ size: number; data: any[]; hasNext: boolean }>(`/feed${qs ? `?${qs}` : ""}`);
  }

  async getPost(idOrAlias: string | number) {
    return this.request<any>(`/feed/${encodeURIComponent(String(idOrAlias))}`);
  }

  async searchPosts(keyword: string, params?: { page?: number; limit?: number }) {
    const query = new URLSearchParams();
    if (params?.page) query.set("page", String(params.page));
    if (params?.limit) query.set("limit", String(params.limit));
    const qs = query.toString();
    return this.request<{ size: number; data: any[]; hasNext: boolean }>(
      `/search/${encodeURIComponent(keyword)}${qs ? `?${qs}` : ""}`,
    );
  }

  async createPost(input: CreatePostInput): Promise<{ insertedId: number }> {
    return this.request<{ insertedId: number }>("/feed", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async updatePost(id: number, input: UpdatePostInput): Promise<string> {
    return this.request<string>(`/feed/${id}`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async setPostTop(id: number, top: number): Promise<string> {
    return this.request<string>(`/feed/top/${id}`, {
      method: "POST",
      body: JSON.stringify({ top }),
    });
  }

  async deletePost(id: number): Promise<string> {
    return this.request<string>(`/feed/${id}`, {
      method: "DELETE",
    });
  }

  // Moments (Forum / Microblog)
  async listMoments(params?: { page?: number; limit?: number }) {
    const query = new URLSearchParams();
    if (params?.page) query.set("page", String(params.page));
    if (params?.limit) query.set("limit", String(params.limit));
    const qs = query.toString();
    return this.request<{ size: number; data: any[]; hasNext: boolean }>(`/moments${qs ? `?${qs}` : ""}`);
  }

  async createMoment(content: string): Promise<{ insertedId: number }> {
    return this.request<{ insertedId: number }>("/moments", {
      method: "POST",
      body: JSON.stringify({ content }),
    });
  }

  async updateMoment(id: number, content: string): Promise<string> {
    return this.request<string>(`/moments/${id}`, {
      method: "POST",
      body: JSON.stringify({ content }),
    });
  }

  async deleteMoment(id: number): Promise<string> {
    return this.request<string>(`/moments/${id}`, {
      method: "DELETE",
    });
  }

  // Comments
  async listComments(feedId: number) {
    return this.request<any[]>(`/comment/${feedId}`);
  }

  async createComment(feedId: number, input: CreateCommentInput): Promise<string> {
    return this.request<string>(`/comment/${feedId}`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async deleteComment(id: number): Promise<string> {
    return this.request<string>(`/comment/${id}`, {
      method: "DELETE",
    });
  }

  // Friends
  async listFriends() {
    return this.request<{ friend_list: any[]; apply_list: any }>("/friend");
  }

  async createFriend(input: CreateFriendInput): Promise<string> {
    return this.request<string>("/friend", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async updateFriend(id: number, input: UpdateFriendInput): Promise<string> {
    return this.request<string>(`/friend/${id}`, {
      method: "PUT",
      body: JSON.stringify(input),
    });
  }

  async deleteFriend(id: number): Promise<string> {
    return this.request<string>(`/friend/${id}`, {
      method: "DELETE",
    });
  }

  // Tags
  async listTags() {
    return this.request<any[]>("/tag");
  }

  async getTag(name: string) {
    return this.request<any>(`/tag/${encodeURIComponent(name)}`);
  }

  // Storage
  async uploadFile(filePath: string): Promise<{ url: string }> {
    const fileName = basename(filePath);
    const buffer = readFileSync(filePath);
    const ext = fileName.split(".").pop()?.toLowerCase() || "";
    const mimeMap: Record<string, string> = {
      png: "image/png",
      jpg: "image/jpeg",
      jpeg: "image/jpeg",
      gif: "image/gif",
      webp: "image/webp",
      svg: "image/svg+xml",
      avif: "image/avif",
      ico: "image/x-icon",
    };
    const mimeType = mimeMap[ext] || "application/octet-stream";
    const form = new FormData();
    form.append("key", fileName);
    form.append("file", new File([new Uint8Array(buffer)], fileName, { type: mimeType }));

    return this.request<{ url: string }>("/storage", {
      method: "POST",
      body: form,
    });
  }

  // Config & Cache
  async getConfig(type: "client" | "server") {
    return this.request<Record<string, unknown>>(`/config/${type}`);
  }

  async updateConfig(type: "client" | "server", entries: Record<string, unknown>): Promise<string> {
    return this.request<string>(`/config/${type}`, {
      method: "POST",
      body: JSON.stringify(entries),
    });
  }

  async clearCache(): Promise<string> {
    return this.request<string>("/config/cache", {
      method: "DELETE",
    });
  }
}
