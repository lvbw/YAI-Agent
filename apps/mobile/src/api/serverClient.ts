import {
  AuthCodeRequestSchema,
  AuthVerifyRequestSchema,
  BuiltinChatRequestSchema,
  ChatStreamEventSchema,
  CreateSessionRequestSchema,
  CreateShareRequestSchema,
  ListMessagesQuerySchema,
  ListQuotaLedgerQuerySchema,
  ListSessionsQuerySchema,
  PersonaUpdateRequestSchema,
  QuickCommandCreateRequestSchema,
  QuickCommandUpdateRequestSchema,
  SubscriptionRestoreRequestSchema,
  SubscriptionVerifyRequestSchema,
  UpdateSessionRequestSchema,
  UploadPresignRequestSchema,
  consumeSseStream,
  type Artifact,
  type AuthCodeRequest,
  type AuthCodeResponse,
  type AuthSessionResponse,
  type AuthVerifyRequest,
  type BuiltinChatRequest,
  type ChatStreamEvent,
  type ConfigResponse,
  type CreateSessionRequest,
  type CreateShareRequest,
  type CreateShareResponse,
  type DocumentDetailResponse,
  type DocumentListResponse,
  type FetchLike,
  type GuestSessionResponse,
  type ListMessagesQuery,
  type ListQuotaLedgerQuery,
  type ListSessionsQuery,
  type PersonaResponse,
  type PersonaUpdateRequest,
  type QuickCommandCreateRequest,
  type QuickCommandListResponse,
  type QuickCommandResponse,
  type QuickCommandUpdateRequest,
  type QuotaLedgerResponse,
  type QuotaSummary,
  type SessionListResponse,
  type SessionMessagesResponse,
  type SessionResponse,
  type ShareListResponse,
  type SubscriptionRestoreRequest,
  type SubscriptionRestoreResponse,
  type SubscriptionStatusResponse,
  type SubscriptionVerifyRequest,
  type SubscriptionVerifyResponse,
  type UpdateSessionRequest,
  type UploadCompleteResponse,
  type UploadPresignRequest,
  type UploadPresignResponse,
} from '@yai/shared';
import { ApiError, isAbortError } from './errors';

/** 会话令牌存取抽象：真实实现写 Keychain / Keystore，测试可注入内存实现。 */
export interface AuthStore {
  getSession(): AuthSessionResponse | null;
  setSession(session: AuthSessionResponse | null): void | Promise<void>;
}

export interface ServerClientOptions {
  baseUrl: string;
  fetchImpl?: FetchLike;
  auth: AuthStore;
  onAuthCleared?: () => void;
}

export interface StreamChatHandlers {
  onEvent: (event: ChatStreamEvent) => void;
  signal?: AbortSignal;
}

export interface ExportArtifactResult {
  fileName: string;
  contentType: string;
  bytes: Uint8Array;
}

type RequestInitLike = RequestInit;

function parseFileName(disposition: string | null, fallback: string): string {
  if (!disposition) return fallback;
  const utf8 = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
  if (utf8?.[1]) {
    try {
      return decodeURIComponent(utf8[1]);
    } catch {
      // 落到普通 filename
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(disposition);
  return plain?.[1] ?? fallback;
}

/**
 * YAI 服务端 API 客户端（REST + SSE）。
 * - 所有需登录的请求自动带 Bearer 会话令牌；401 时用 refresh token 轮换一次并重试。
 * - 不接收 apiKey、不代理 BYOK；上传直传 URL 不带登录态。
 * - 错误统一解析为 ApiError（code / message / actions / details）。
 */
export class ServerClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: FetchLike;
  private readonly auth: AuthStore;
  private readonly onAuthCleared: (() => void) | undefined;

  constructor(options: ServerClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.fetchImpl = options.fetchImpl ?? (fetch as unknown as FetchLike);
    this.auth = options.auth;
    this.onAuthCleared = options.onAuthCleared;
  }

  private endpoint(path: string): string {
    return `${this.baseUrl}${path.startsWith('/') ? path : `/${path}`}`;
  }

  private queryString(params: Record<string, string | number | undefined>): string {
    const parts: string[] = [];
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined) continue;
      parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
    }
    return parts.length > 0 ? `?${parts.join('&')}` : '';
  }

  private async toApiError(response: Response): Promise<ApiError> {
    let body: unknown;
    try {
      const text = await response.text();
      if (text) body = JSON.parse(text);
    } catch {
      // 非 JSON 错误体按状态码兜底
    }
    return ApiError.fromResponse(response.status, body, response.headers?.get?.('retry-after') ?? null);
  }

  private async parseJson<T>(response: Response): Promise<T> {
    if (!response.ok) throw await this.toApiError(response);
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  }

  private validate<T>(parseResult: { success: true; data: T } | { success: false; error: { issues: Array<{ message?: string }> } }): T {
    if (!parseResult.success) {
      throw new ApiError('INVALID_REQUEST', parseResult.error.issues[0]?.message ?? '请求参数不合法', { status: 400 });
    }
    return parseResult.data;
  }

  private async publicPost<T>(path: string, body: unknown): Promise<T> {
    const response = await this.fetchImpl(this.endpoint(path), {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
    });
    return this.parseJson<T>(response);
  }

  private async publicGet<T>(path: string): Promise<T> {
    const response = await this.fetchImpl(this.endpoint(path), {
      method: 'GET',
      headers: { accept: 'application/json' },
    });
    return this.parseJson<T>(response);
  }

  private async refreshSession(): Promise<AuthSessionResponse | null> {
    const current = this.auth.getSession();
    if (!current?.refreshToken) return null;
    let response: Response;
    try {
      response = await this.fetchImpl(this.endpoint('/api/v1/auth/refresh'), {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ refreshToken: current.refreshToken }),
      });
    } catch {
      return null;
    }
    if (!response.ok) {
      try {
        await response.text();
      } catch {
        // ignore
      }
      return null;
    }
    const next = (await response.json()) as AuthSessionResponse;
    await this.auth.setSession(next);
    return next;
  }

  private async authorizedFetch(path: string, init: RequestInitLike = {}, allowRefresh = true): Promise<Response> {
    const session = this.auth.getSession();
    if (!session) {
      throw new ApiError('UNAUTHORIZED', '请先登录后再继续', { status: 401 });
    }
    const baseHeaders: Record<string, string> = { accept: 'application/json' };
    const buildHeaders = (token: string): Record<string, string> => ({
      ...baseHeaders,
      ...((init.headers as Record<string, string> | undefined) ?? {}),
      authorization: `Bearer ${token}`,
    });
    let response = await this.fetchImpl(this.endpoint(path), { ...init, headers: buildHeaders(session.token) });
    if (response.status === 401 && allowRefresh) {
      try {
        await response.text();
      } catch {
        // ignore
      }
      const next = await this.refreshSession();
      if (!next) {
        await this.auth.setSession(null);
        this.onAuthCleared?.();
        throw new ApiError('UNAUTHORIZED', '登录已过期，请重新登录', { status: 401 });
      }
      response = await this.fetchImpl(this.endpoint(path), { ...init, headers: buildHeaders(next.token) });
    }
    if (response.status === 401) {
      try {
        await response.text();
      } catch {
        // ignore
      }
      await this.auth.setSession(null);
      this.onAuthCleared?.();
      throw new ApiError('UNAUTHORIZED', '登录已过期，请重新登录', { status: 401 });
    }
    return response;
  }

  private async authorizedJson<T>(path: string, init: RequestInitLike = {}): Promise<T> {
    const response = await this.authorizedFetch(path, init);
    return this.parseJson<T>(response);
  }

  async requestCode(input: AuthCodeRequest): Promise<AuthCodeResponse> {
    const payload = this.validate(AuthCodeRequestSchema.safeParse(input));
    return this.publicPost<AuthCodeResponse>('/api/v1/auth/code', payload);
  }

  async verify(input: AuthVerifyRequest): Promise<AuthSessionResponse> {
    const payload = this.validate(AuthVerifyRequestSchema.safeParse(input));
    const session = await this.publicPost<AuthSessionResponse>('/api/v1/auth/verify', payload);
    await this.auth.setSession(session);
    return session;
  }

  async refresh(): Promise<AuthSessionResponse> {
    const next = await this.refreshSession();
    if (!next) {
      await this.auth.setSession(null);
      this.onAuthCleared?.();
      throw new ApiError('UNAUTHORIZED', '登录已过期，请重新登录', { status: 401 });
    }
    return next;
  }

  async logout(): Promise<void> {
    const session = this.auth.getSession();
    if (!session) return;
    try {
      // 直接调用而不走 authorizedFetch：退出登录不应触发 refresh / 登录过期浮层
      const response = await this.fetchImpl(this.endpoint('/api/v1/auth/logout'), {
        method: 'POST',
        headers: { accept: 'application/json', authorization: `Bearer ${session.token}` },
      });
      if (!response.ok) await response.text().catch(() => undefined);
    } catch {
      // 退出登录以本机清除为准（离线也允许退出）
    } finally {
      await this.auth.setSession(null);
    }
  }

  async getQuota(): Promise<QuotaSummary> {
    return this.authorizedJson<QuotaSummary>('/api/v1/quota', { method: 'GET' });
  }

  /** 启动时拉取 feature flags / 上限 / 提示词版本（公开只读；P1 flag 默认关闭）。 */
  async getConfig(): Promise<ConfigResponse> {
    return this.publicGet<ConfigResponse>('/api/v1/config');
  }

  /** 账号级人设（登录用户；游客只走本机，不调用此接口）。 */
  async getPersona(): Promise<PersonaResponse> {
    return this.authorizedJson<PersonaResponse>('/api/v1/personalization/persona', { method: 'GET' });
  }

  /** 保存账号级人设：携带 baseVersion；版本冲突返回 409 CONFLICT（details.current 为服务端当前值）。 */
  async updatePersona(input: PersonaUpdateRequest): Promise<PersonaResponse> {
    const payload = this.validate(PersonaUpdateRequestSchema.safeParse(input));
    return this.authorizedJson<PersonaResponse>('/api/v1/personalization/persona', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
  }

  /** 账号级快捷指令列表（首次调用服务端幂等播种 4 条预置；只返回未删除项）。 */
  async listQuickCommands(): Promise<QuickCommandListResponse> {
    return this.authorizedJson<QuickCommandListResponse>('/api/v1/personalization/quick-commands', { method: 'GET' });
  }

  async createQuickCommand(input: QuickCommandCreateRequest): Promise<QuickCommandResponse> {
    const payload = this.validate(QuickCommandCreateRequestSchema.safeParse(input));
    return this.authorizedJson<QuickCommandResponse>('/api/v1/personalization/quick-commands', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
  }

  /** 编辑快捷指令：携带 baseVersion；归属他人 / 不存在 404，版本冲突 409。 */
  async updateQuickCommand(id: string, input: QuickCommandUpdateRequest): Promise<QuickCommandResponse> {
    if (!id.trim()) throw new ApiError('INVALID_REQUEST', '快捷指令 id 不能为空', { status: 400 });
    const payload = this.validate(QuickCommandUpdateRequestSchema.safeParse(input));
    return this.authorizedJson<QuickCommandResponse>(
      `/api/v1/personalization/quick-commands/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      },
    );
  }

  /** 删除快捷指令（服务端软删除 tombstone；204）。 */
  async deleteQuickCommand(id: string): Promise<void> {
    if (!id.trim()) throw new ApiError('INVALID_REQUEST', '快捷指令 id 不能为空', { status: 400 });
    await this.authorizedJson<void>(`/api/v1/personalization/quick-commands/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }

  /**
   * 额度流水（支持 limit + cursor 游标分页）。
   * 兼容旧调用：传 number 仍按 limit 处理；传对象按 strict query 校验。
   */
  async getQuotaLedger(query: number | ListQuotaLedgerQuery = {}): Promise<QuotaLedgerResponse> {
    let payload: ListQuotaLedgerQuery;
    if (typeof query === 'number') {
      if (!Number.isInteger(query) || query < 1 || query > 100) {
        throw new ApiError('INVALID_REQUEST', 'limit 需为 1–100 的整数', { status: 400 });
      }
      payload = { limit: query };
    } else {
      payload = this.validate(ListQuotaLedgerQuerySchema.safeParse(query));
    }
    const qs = this.queryString({ limit: payload.limit, cursor: payload.cursor });
    return this.authorizedJson<QuotaLedgerResponse>(`/api/v1/quota/ledger${qs}`, { method: 'GET' });
  }

  /** 跨设备会话列表：按更新时间倒序，可按智能体过滤，支持 cursor 游标分页；仅返回当前登录用户会话。 */
  async listSessions(query: ListSessionsQuery = {}): Promise<SessionListResponse> {
    const payload = this.validate(ListSessionsQuerySchema.safeParse(query));
    const qs = this.queryString({ agentId: payload.agentId, limit: payload.limit, cursor: payload.cursor });
    return this.authorizedJson<SessionListResponse>(`/api/v1/sessions${qs}`, { method: 'GET' });
  }

  async createSession(input: CreateSessionRequest): Promise<SessionResponse> {
    const payload = this.validate(CreateSessionRequestSchema.safeParse(input));
    return this.authorizedJson<SessionResponse>('/api/v1/sessions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
  }

  async getSessionMessages(sessionId: string, query: ListMessagesQuery = {}): Promise<SessionMessagesResponse> {
    if (!sessionId.trim()) throw new ApiError('INVALID_REQUEST', '会话 id 不能为空', { status: 400 });
    const payload = this.validate(ListMessagesQuerySchema.safeParse(query));
    const qs = this.queryString({ limit: payload.limit, cursor: payload.cursor });
    return this.authorizedJson<SessionMessagesResponse>(
      `/api/v1/sessions/${encodeURIComponent(sessionId)}/messages${qs}`,
      { method: 'GET' },
    );
  }

  async updateSession(sessionId: string, input: UpdateSessionRequest): Promise<SessionResponse> {
    if (!sessionId.trim()) throw new ApiError('INVALID_REQUEST', '会话 id 不能为空', { status: 400 });
    const payload = this.validate(UpdateSessionRequestSchema.safeParse(input));
    return this.authorizedJson<SessionResponse>(`/api/v1/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
  }

  async deleteSession(sessionId: string): Promise<void> {
    if (!sessionId.trim()) throw new ApiError('INVALID_REQUEST', '会话 id 不能为空', { status: 400 });
    await this.authorizedJson<void>(`/api/v1/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE' });
  }

  /** 我创建的只读分享列表（管理 / 撤销）。 */
  async listShares(): Promise<ShareListResponse> {
    return this.authorizedJson<ShareListResponse>('/api/v1/shares', { method: 'GET' });
  }

  async createShare(input: CreateShareRequest): Promise<CreateShareResponse> {
    const payload = this.validate(CreateShareRequestSchema.safeParse(input));
    return this.authorizedJson<CreateShareResponse>('/api/v1/shares', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
  }

  async revokeShare(token: string): Promise<void> {
    if (!token.trim()) throw new ApiError('INVALID_REQUEST', '分享 token 不能为空', { status: 400 });
    await this.authorizedJson<void>(`/api/v1/shares/${encodeURIComponent(token)}`, { method: 'DELETE' });
  }

  /** 游客体验会话：不登录也可获得 1 次内置通用对话（令牌不持久化到服务端用户）。 */
  async requestGuestSession(): Promise<GuestSessionResponse> {
    return this.publicPost<GuestSessionResponse>('/api/v1/auth/guest', {});
  }

  async verifySubscription(input: SubscriptionVerifyRequest): Promise<SubscriptionVerifyResponse> {
    const payload = this.validate(SubscriptionVerifyRequestSchema.safeParse(input));
    return this.authorizedJson<SubscriptionVerifyResponse>('/api/v1/subscriptions/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
  }

  async restoreSubscription(input: SubscriptionRestoreRequest): Promise<SubscriptionRestoreResponse> {
    const payload = this.validate(SubscriptionRestoreRequestSchema.safeParse(input));
    return this.authorizedJson<SubscriptionRestoreResponse>('/api/v1/subscriptions/restore', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
  }

  async getSubscription(): Promise<SubscriptionStatusResponse> {
    return this.authorizedJson<SubscriptionStatusResponse>('/api/v1/subscriptions', { method: 'GET' });
  }

  private async consumeChatStream(
    response: Response,
    handlers: StreamChatHandlers,
  ): Promise<{ aborted: boolean }> {
    if (!response.ok) throw await this.toApiError(response);
    if (!response.body) {
      throw new ApiError('UPSTREAM_ERROR', '服务未返回流式响应', { status: 502, retryable: true });
    }
    let invalidEvent = false;
    try {
      await consumeSseStream(response.body, (data) => {
        if (!data || data === '[DONE]') return;
        let parsed: unknown;
        try {
          parsed = JSON.parse(data);
        } catch {
          invalidEvent = true;
          return;
        }
        const event = ChatStreamEventSchema.safeParse(parsed);
        if (event.success) handlers.onEvent(event.data);
        else invalidEvent = true;
      });
    } catch (error) {
      if (handlers.signal?.aborted || isAbortError(error)) return { aborted: true };
      throw error;
    }
    if (invalidEvent) {
      throw new ApiError('UPSTREAM_ERROR', '服务端返回了无法解析的流式事件', { status: 502, retryable: true });
    }
    return { aborted: false };
  }

  /**
   * 内置模型流式对话（POST /api/v1/chat/stream）。
   * 发送前错误（402 / 400 / 401 等）以 ApiError 抛出；流内 error 事件通过 onEvent 交付。
   * 用户停止 = abort signal；返回 { aborted: true }，调用方保留已收到内容。
   */
  async streamChat(input: BuiltinChatRequest, handlers: StreamChatHandlers): Promise<{ aborted: boolean }> {
    const payload = this.validate(BuiltinChatRequestSchema.safeParse(input));
    let response: Response;
    try {
      response = await this.authorizedFetch('/api/v1/chat/stream', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'text/event-stream' },
        body: JSON.stringify(payload),
        ...(handlers.signal ? { signal: handlers.signal } : {}),
      });
    } catch (error) {
      if (handlers.signal?.aborted || isAbortError(error)) return { aborted: true };
      throw error;
    }
    return this.consumeChatStream(response, handlers);
  }

  /** 游客内置通用对话：使用游客令牌（gst_）而非登录令牌；不触发 refresh。 */
  async streamGuestChat(
    input: BuiltinChatRequest,
    guestToken: string,
    handlers: StreamChatHandlers,
  ): Promise<{ aborted: boolean }> {
    const payload = this.validate(BuiltinChatRequestSchema.safeParse(input));
    let response: Response;
    try {
      response = await this.fetchImpl(this.endpoint('/api/v1/chat/stream'), {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'text/event-stream',
          authorization: `Bearer ${guestToken}`,
        },
        body: JSON.stringify(payload),
        ...(handlers.signal ? { signal: handlers.signal } : {}),
      });
    } catch (error) {
      if (handlers.signal?.aborted || isAbortError(error)) return { aborted: true };
      throw error;
    }
    return this.consumeChatStream(response, handlers);
  }

  async presignUpload(input: UploadPresignRequest): Promise<UploadPresignResponse> {
    const payload = this.validate(UploadPresignRequestSchema.safeParse(input));
    return this.authorizedJson<UploadPresignResponse>('/api/v1/uploads/presign', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
  }

  private resolveUploadUrl(raw: string): string {
    if (!/^https?:\/\//i.test(raw)) return this.endpoint(raw);
    try {
      const target = new URL(raw);
      const base = new URL(this.baseUrl);
      // 服务端默认 PUBLIC_API_BASE_URL 可能是 localhost；真机 / 模拟器通过局域网地址访问时改写 host（签名在查询串，不受影响）
      const localHosts = new Set(['localhost', '127.0.0.1']);
      if (localHosts.has(target.hostname) && !localHosts.has(base.hostname)) {
        target.protocol = base.protocol;
        target.host = base.host;
        return target.toString();
      }
      return raw;
    } catch {
      return raw;
    }
  }

  /** 凭预签名 URL 直传原始字节；不携带登录令牌（签名即授权）。 */
  async uploadContent(presign: UploadPresignResponse, bytes: Uint8Array): Promise<void> {
    const response = await this.fetchImpl(this.resolveUploadUrl(presign.upload.url), {
      method: presign.upload.method,
      headers: presign.upload.headers,
      body: bytes as unknown as BodyInit,
      redirect: 'error',
    });
    if (!response.ok) throw await this.toApiError(response);
    await response.text().catch(() => undefined);
  }

  async completeUpload(attachmentId: string): Promise<UploadCompleteResponse> {
    return this.authorizedJson<UploadCompleteResponse>(`/api/v1/uploads/${encodeURIComponent(attachmentId)}/complete`, {
      method: 'POST',
    });
  }

  async listDocuments(sessionId?: string): Promise<DocumentListResponse> {
    const query = sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : '';
    return this.authorizedJson<DocumentListResponse>(`/api/v1/documents${query}`, { method: 'GET' });
  }

  async getDocument(id: string): Promise<DocumentDetailResponse> {
    return this.authorizedJson<DocumentDetailResponse>(`/api/v1/documents/${encodeURIComponent(id)}`, { method: 'GET' });
  }

  async exportArtifact(id: string, format: Artifact['format']): Promise<ExportArtifactResult> {
    const response = await this.authorizedFetch(
      `/api/v1/artifacts/${encodeURIComponent(id)}/export?format=${format}`,
      { method: 'POST', headers: { accept: '*/*' } },
    );
    if (!response.ok) throw await this.toApiError(response);
    const bytes = new Uint8Array(await response.arrayBuffer());
    return {
      fileName: parseFileName(response.headers?.get?.('content-disposition') ?? null, `${id}.${format}`),
      contentType: response.headers?.get?.('content-type') ?? (format === 'pdf' ? 'application/pdf' : 'text/markdown'),
      bytes,
    };
  }
}
