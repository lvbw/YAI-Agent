import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetch as expoFetch } from 'expo/fetch';
import {
  ByokError,
  DEFAULT_FEATURE_FLAGS,
  ERROR_CODES,
  MAX_UPLOAD_BYTES,
  PERSONALIZATION_LIMITS,
  QUICK_COMMAND_LIMIT,
  getAgent,
  getBuiltinModel,
  getProviderPreset,
  normalizeBaseUrl,
  validatePersonaInput,
  type AgentId,
  type Artifact,
  type AuthCodeRequest,
  type AuthCodeResponse,
  type AuthSessionResponse,
  type AuthVerifyRequest,
  type BuiltinChatRequest,
  type BuiltinModelId,
  type ChatStreamEvent,
  type ConfigResponse,
  type CustomModelMeta,
  type DocumentDetailResponse,
  type DocumentSummary,
  type ErrorAction,
  type FeatureFlags,
  type FetchLike,
  type GuestSessionResponse,
  type ListQuotaLedgerQuery,
  type ModelRef,
  type PersonaInput,
  type ProviderId,
  type QuickCommand,
  type QuickCommandCreateRequest,
  type QuickCommandUpdateRequest,
  type QuotaLedgerResponse,
  type QuotaSummary,
  type SessionSummary,
  type ShareListResponse,
  type Source,
  type SubscriptionEntitlement,
} from '@yai/shared';
import { API_BASE_URL } from '../config/api';
import { ApiError, isAbortError } from '../api/errors';
import { ServerClient, type AuthStore, type StreamChatHandlers } from '../api/serverClient';
import { validatePickedDocument } from '../core/attachments';
import { buildConversationMarkdown, buildExportBundle, serializeExportBundle } from '../core/export';
import { buildShareRequestForMessage, buildShareRequestFromSession } from '../core/shares';
import {
  createHistorySyncState,
  mergeRemoteHistory,
  type HistorySyncState,
  type RemoteSessionBundle,
} from '../core/sync';
import { buildByokHistory } from '../core/history';
import { createId } from '../core/ids';
import {
  isDefaultQuickCommands,
  isConflictError,
  localQuickCommandsToUpload,
  mergePersonaAfterLogin,
  personaConflictSummary,
  personaFromConflict,
  personaInputFromPersona,
  quickCommandConflictSummary,
  quickCommandFromConflict,
  sortQuickCommands,
  type P1FeatureKey,
} from '../core/personalization';
import { agentDefaultBuiltinId, resolveModel, sameModelRef } from '../core/models';
import {
  builtinEstimate,
  formatEstimate,
  parseQuotaErrorDetails,
  quotaConfirmMessage,
  type QuotaErrorDetails,
} from '../core/quota';
import {
  addCustomModel as addCustomModelState,
  appendMessageDelta,
  appendUserMessage,
  applyStreamEvent,
  attachDocument as attachDocumentState,
  beginAssistantMessage,
  buildChatHistory,
  clearServerSessionBindings,
  clearSessionMessages as clearSessionMessagesState,
  createLocalQuickCommand,
  createSession as createSessionState,
  deleteCustomModel as deleteCustomModelState,
  failAssistantMessage,
  finishAssistantMessage,
  getCurrentSession,
  getSession,
  prepareRegenerate,
  removeDocument as removeDocumentState,
  removeLocalQuickCommand,
  resetLocalState,
  resetPersonalizationState,
  saveLocalPersona,
  selectAgent as selectAgentState,
  selectModel as selectModelState,
  setQuota,
  setSessionServerSessionId,
  setWebSearchEnabled,
  switchSession as switchSessionState,
  updateLocalQuickCommand,
} from '../core/state';
import type { AppState, ChatError, ChatMessageItem } from '../core/types';
import { newServerSessionId } from '../core/ids';
import { deleteModelKey, loadModelKey, saveModelKey } from '../security/keyStore';
import { loadAuthSession, loadGuestSession, saveAuthSession, saveGuestSession } from '../security/sessionStore';
import { guestSessionAvailable } from '../core/guestSession';
import { iapClient } from '../services/iapService';
import { pickedDocumentSize, pickDocumentAsset, readPickedDocumentBytes } from '../services/attachmentService';
import { copyText, shareBytesExport, shareTextExport } from '../services/shareService';
import { clearAppState, loadAppState, saveAppState } from '../storage/localStore';
import {
  prepareByokPrompt,
  promptMetaFromAssembled,
  streamChatOnDevice,
} from '../providers/directClient';
import { useTheme } from '../theme';

export type ScreenName = 'launch' | 'chat' | 'agents' | 'models' | 'me';
export type AccountPage = 'ledger' | 'shares' | null;
export type PersonalizationPage = 'hub' | 'persona' | 'quickCommands' | 'p1' | null;

export interface PersonalizationSyncState {
  status: 'idle' | 'loading' | 'success' | 'error';
  lastSyncedAt: string | null;
  error: string | null;
}

export interface PersonalizationMutationResult {
  ok: boolean;
  conflict?: boolean;
}

export type ShareSheetTarget = { kind: 'session' } | { kind: 'message'; messageId: string };

export type SheetState =
  | { type: 'model'; returnTo?: ScreenName }
  | { type: 'agent' }
  | { type: 'upgrade' }
  | { type: 'quota'; details?: QuotaErrorDetails }
  | { type: 'sessions' }
  | { type: 'quickCommands' }
  | { type: 'share'; target: ShareSheetTarget }
  | null;

const MAX_HISTORY_SESSION_PAGES = 50;

export interface ConfirmState {
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
  onConfirm: () => void | Promise<void>;
}

export interface ToastState {
  id: number;
  message: string;
  kind: 'ok' | 'warn';
}

export interface SaveCustomModelInput {
  id?: string;
  providerId: ProviderId;
  name: string;
  baseUrl: string;
  model: string;
  apiKey: string;
}

export interface AppController {
  hydrated: boolean;
  state: AppState;
  auth: AuthSessionResponse | null;
  guestSession: GuestSessionResponse | null;
  subscription: SubscriptionEntitlement | null;
  subscriptionBusy: boolean;
  iapMode: 'mock' | 'live';
  screen: ScreenName;
  accountPage: AccountPage;
  personalizationPage: PersonalizationPage;
  p1Feature: P1FeatureKey | null;
  personalizationSync: PersonalizationSyncState;
  personalizationRevision: number;
  config: ConfigResponse | null;
  featureFlags: FeatureFlags;
  personalizationLimits: ConfigResponse['limits'];
  historySync: HistorySyncState;
  /** 每个云端会话更早消息的游标（serverSessionId -> nextCursor）。 */
  historyCursors: Record<string, string>;
  olderMessagesLoading: boolean;
  olderMessagesError: string | null;
  sheet: SheetState;
  shareHideAttachments: boolean;
  configTarget: { modelId?: string } | null;
  login: { reason?: string } | null;
  confirm: ConfirmState | null;
  confirmBusy: boolean;
  sourceDetail: Source | null;
  artifactPreview: Artifact | null;
  toast: ToastState | null;
  streaming: boolean;
  uploading: boolean;
  exporting: boolean;
  sharing: boolean;
  apiBaseUrl: string;
  navigate: (screen: ScreenName) => void;
  openAccountPage: (page: Exclude<AccountPage, null>) => void;
  closeAccountPage: () => void;
  openPersonalization: (page: 'hub' | 'persona' | 'quickCommands') => void;
  closePersonalizationPage: () => void;
  openP1Feature: (feature: P1FeatureKey) => void;
  refreshConfig: () => void;
  syncPersonalization: () => void;
  savePersona: (input: PersonaInput) => Promise<PersonalizationMutationResult>;
  createQuickCommand: (input: QuickCommandCreateRequest) => Promise<PersonalizationMutationResult>;
  updateQuickCommand: (
    id: string,
    input: QuickCommandUpdateRequest,
  ) => Promise<PersonalizationMutationResult>;
  deleteQuickCommand: (id: string) => Promise<boolean>;
  askDeleteQuickCommand: (id: string, title: string) => void;
  syncHistory: () => void;
  loadOlderMessages: () => void;
  fetchQuotaLedger: (query?: number | ListQuotaLedgerQuery) => Promise<QuotaLedgerResponse>;
  fetchShares: () => Promise<ShareListResponse>;
  askRevokeShare: (token: string, title: string, onRevoked?: () => void) => void;
  copyShareLink: (url: string) => void;
  shareCurrentConversation: () => void;
  shareMessage: (messageId: string) => void;
  setShareHideAttachments: (value: boolean) => void;
  confirmShare: () => void;
  openSheet: (sheet: SheetState) => void;
  closeSheet: () => void;
  openConfig: (modelId?: string) => void;
  closeConfig: () => void;
  openLogin: (reason?: string) => void;
  closeLogin: () => void;
  onLoginSuccess: (session: AuthSessionResponse) => void;
  requestLoginCode: (input: AuthCodeRequest) => Promise<AuthCodeResponse>;
  verifyLoginCode: (input: AuthVerifyRequest) => Promise<AuthSessionResponse>;
  logout: () => Promise<void>;
  showToast: (message: string, kind?: 'ok' | 'warn') => void;
  closeConfirm: () => void;
  acceptConfirm: () => Promise<void>;
  openSourceDetail: (source: Source) => void;
  closeSourceDetail: () => void;
  openArtifactPreview: (artifact: Artifact) => void;
  closeArtifactPreview: () => void;
  selectModel: (ref: ModelRef) => void;
  selectAgent: (agentId: AgentId) => void;
  askSelectP1: () => void;
  createNewSession: () => void;
  switchSession: (sessionId: string) => void;
  askClearCurrentSession: () => void;
  exportConversation: () => void;
  toggleWebSearch: () => void;
  send: (text: string) => void;
  stop: () => void;
  regenerate: (messageId: string) => void;
  retry: (message: ChatMessageItem) => void;
  handleErrorAction: (action: ErrorAction, message: ChatMessageItem) => void;
  copyMessage: (text: string) => void;
  exportMessage: (text: string) => void;
  pickAndUploadDocument: () => void;
  retryDocument: (document: DocumentSummary) => void;
  removeSessionDocument: (documentId: string) => void;
  loadDocumentDetail: (attachmentId: string) => Promise<DocumentDetailResponse>;
  saveCustomModel: (input: SaveCustomModelInput) => Promise<void>;
  deleteCustomModel: (modelId: string) => void;
  exportAllData: () => Promise<void>;
  askDeleteAllData: () => void;
  exportArtifactFile: (artifact: Artifact, format: 'md' | 'pdf') => Promise<{ fileName: string; mode: 'shared' | 'saved' }>;
  refreshSubscription: () => void;
  purchasePro: (productId: string) => void;
  restorePurchases: () => void;
}

const serverFetch = expoFetch as unknown as FetchLike;

function dateStamp(): string {
  return new Date().toISOString().slice(0, 10);
}

function chatErrorFromApi(error: ApiError, fallbackActions?: ErrorAction[]): ChatError {
  return {
    code: error.code,
    message: error.message,
    retryable: error.retryable,
    actions: error.actions ?? fallbackActions ?? ['retry'],
  };
}

function chatErrorFromByok(error: unknown): ChatError {
  if (error instanceof ByokError) {
    return {
      code: error.code,
      message: error.message,
      retryable: error.retryable,
      actions: ['retry', 'edit_config', 'switch_builtin'],
    };
  }
  const message = error instanceof Error ? error.message : '自有模型请求失败，请重试';
  return { code: 'UPSTREAM', message, retryable: true, actions: ['retry', 'edit_config', 'switch_builtin'] };
}

export function useAppController(): AppController {
  const { appearance, resetAppearance } = useTheme();
  const [hydrated, setHydrated] = useState(false);
  const [state, setState] = useState<AppState>(() => resetLocalState());
  const stateRef = useRef(state);
  const [auth, setAuth] = useState<AuthSessionResponse | null>(null);
  const authRef = useRef<AuthSessionResponse | null>(null);
  const [guestSession, setGuestSession] = useState<GuestSessionResponse | null>(null);
  const guestSessionRef = useRef<GuestSessionResponse | null>(null);
  const [subscription, setSubscription] = useState<SubscriptionEntitlement | null>(null);
  const [subscriptionBusy, setSubscriptionBusy] = useState(false);
  const [screen, setScreen] = useState<ScreenName>('launch');
  const [accountPage, setAccountPage] = useState<AccountPage>(null);
  const [personalizationPage, setPersonalizationPage] = useState<PersonalizationPage>(null);
  const [personalizationBack, setPersonalizationBack] = useState<'hub' | null>(null);
  const [p1Feature, setP1Feature] = useState<P1FeatureKey | null>(null);
  const [personalizationSync, setPersonalizationSync] = useState<PersonalizationSyncState>({
    status: 'idle',
    lastSyncedAt: null,
    error: null,
  });
  const personalizationSyncingRef = useRef(false);
  const [personalizationRevision, setPersonalizationRevision] = useState(0);
  const [config, setConfig] = useState<ConfigResponse | null>(null);
  const [historySync, setHistorySync] = useState<HistorySyncState>(() => createHistorySyncState());
  const historySyncingRef = useRef(false);
  const [historyCursors, setHistoryCursors] = useState<Record<string, string>>({});
  const historyCursorsRef = useRef<Record<string, string>>({});
  const [olderMessagesLoading, setOlderMessagesLoading] = useState(false);
  const olderMessagesLoadingRef = useRef(false);
  const [olderMessagesError, setOlderMessagesError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<SheetState>(null);
  const [shareHideAttachments, setShareHideAttachmentsState] = useState(false);
  const [configTarget, setConfigTarget] = useState<{ modelId?: string } | null>(null);
  const [login, setLogin] = useState<{ reason?: string } | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [sourceDetail, setSourceDetail] = useState<Source | null>(null);
  const [artifactPreview, setArtifactPreview] = useState<Artifact | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [streaming, setStreaming] = useState(false);
  const streamingRef = useRef<{ sessionId: string; messageId: string; controller: AbortController } | null>(null);
  const [uploading, setUploading] = useState(false);
  const uploadingRef = useRef(false);
  const [exporting, setExporting] = useState(false);
  const [sharing, setSharing] = useState(false);
  const sharingRef = useRef(false);
  const pendingAuthActionRef = useRef<null | (() => void | Promise<void>)>(null);

  const updateState = useCallback((updater: (current: AppState) => AppState): AppState => {
    const next = updater(stateRef.current);
    stateRef.current = next;
    setState(next);
    return next;
  }, []);

  const showToast = useCallback((message: string, kind: 'ok' | 'warn' = 'ok') => {
    setToast({ id: Date.now() + Math.random(), message, kind });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2800);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);

  const authStore = useMemo<AuthStore>(
    () => ({
      getSession: () => authRef.current,
      setSession: (next) => {
        authRef.current = next;
        setAuth(next);
        void saveAuthSession(next).catch(() => undefined);
      },
    }),
    [],
  );

  const client = useMemo(
    () =>
      new ServerClient({
        baseUrl: API_BASE_URL,
        fetchImpl: serverFetch,
        auth: authStore,
        onAuthCleared: () => {
          authRef.current = null;
          setAuth(null);
          setAccountPage(null);
          setPersonalizationPage(null);
          setPersonalizationBack(null);
          setP1Feature(null);
          setPersonalizationSync({ status: 'idle', lastSyncedAt: null, error: null });
          updateState((current) => resetPersonalizationState(current));
          setPersonalizationRevision((value) => value + 1);
          setHistorySync(createHistorySyncState());
          historyCursorsRef.current = {};
          setHistoryCursors({});
          setOlderMessagesError(null);
          setSheet((current) => (current?.type === 'share' ? null : current));
          setLogin({ reason: '登录已过期，请重新登录' });
        },
      }),
    [authStore, updateState],
  );

  const applyQuota = useCallback(
    (quota: QuotaSummary) => {
      updateState((current) => setQuota(current, quota));
      const currentAuth = authRef.current;
      if (currentAuth && currentAuth.user.plan !== quota.plan) {
        const next: AuthSessionResponse = {
          ...currentAuth,
          user: { ...currentAuth.user, plan: quota.plan },
        };
        authRef.current = next;
        setAuth(next);
        void saveAuthSession(next).catch(() => undefined);
      }
    },
    [updateState],
  );

  const refreshQuota = useCallback(async () => {
    if (!authRef.current) return;
    try {
      const quota = await client.getQuota();
      applyQuota(quota);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return;
    }
  }, [client, applyQuota]);

  const refreshSubscription = useCallback(async () => {
    if (!authRef.current) {
      setSubscription(null);
      return;
    }
    try {
      const status = await client.getSubscription();
      setSubscription(status.entitlement);
      applyQuota(status.quota);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return;
    }
  }, [client, applyQuota]);

  /** 公开配置：feature flags / 上限 / 提示词版本；失败时保留默认值，不阻塞启动与 P0。 */
  const refreshConfig = useCallback(async () => {
    try {
      const next = await client.getConfig();
      setConfig(next);
    } catch {
      // 保留上次配置或默认 flags（P1 默认关闭），不影响 P0 与主流程
    }
  }, [client]);

  /**
   * 账号级个性化同步（人设 + 快捷指令）：
   * - 账号为空且游客本机有内容 → 采纳本机并回传服务端；
   * - 账号非空 → 账号权威，覆盖本机缓存；
   * - 失败保留本机缓存并提示，不阻塞对话；
   * - 外观仅设备本地，不在此同步。
   */
  const syncPersonalization = useCallback(
    async (options: { silent?: boolean } = {}) => {
      if (!authRef.current || personalizationSyncingRef.current) return;
      personalizationSyncingRef.current = true;
      setPersonalizationSync((current) => ({ ...current, status: 'loading', error: null }));
      try {
        const [personaResponse, quickCommandsResponse] = await Promise.all([
          client.getPersona(),
          client.listQuickCommands(),
        ]);
        let persona = personaResponse.persona;
        const local = stateRef.current.persona;
        const merged = mergePersonaAfterLogin(persona, local);
        if (merged.uploadLocal) {
          const uploaded = await client.updatePersona({
            ...personaInputFromPersona(local),
            baseVersion: persona.version,
          });
          persona = uploaded.persona;
        }

        let items = quickCommandsResponse.items;
        if (isDefaultQuickCommands(items)) {
          const uploads = localQuickCommandsToUpload(stateRef.current.quickCommands);
          const allowed = Math.max(0, QUICK_COMMAND_LIMIT - items.length);
          const pending = uploads.slice(0, allowed);
          if (pending.length > 0) {
            for (const input of pending) {
              try {
                await client.createQuickCommand(input);
              } catch (error) {
                if (error instanceof ApiError && error.code === ERROR_CODES.LIMIT_EXCEEDED) break;
                throw error;
              }
            }
            const refreshed = await client.listQuickCommands();
            items = refreshed.items;
          }
        }

        updateState((current) => ({
          ...current,
          persona,
          quickCommands: sortQuickCommands(items).slice(0, QUICK_COMMAND_LIMIT),
        }));
        setPersonalizationRevision((value) => value + 1);
        setPersonalizationSync({
          status: 'success',
          lastSyncedAt: new Date().toISOString(),
          error: null,
        });
        if (!options.silent) showToast('已同步账号个性化设置');
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          setPersonalizationSync((current) => ({ ...current, status: 'idle', error: null }));
          return;
        }
        const message = error instanceof Error ? error.message : '个性化同步失败，请重试';
        setPersonalizationSync((current) => ({ ...current, status: 'error', error: message }));
        if (!options.silent) showToast(message, 'warn');
      } finally {
        personalizationSyncingRef.current = false;
      }
    },
    [client, updateState, showToast],
  );

  /** 拉取云端会话与消息并合并进本机历史（跨设备，会话 / 消息支持游标分页）；不删除本地未同步对话。 */
  const syncHistory = useCallback(async () => {
    if (!authRef.current || historySyncingRef.current) return;
    historySyncingRef.current = true;
    setHistorySync((current) => ({ ...current, status: 'loading', error: null }));
    try {
      const sessions: SessionSummary[] = [];
      const seenCursors = new Set<string>();
      let cursor: string | undefined;
      for (let page = 0; page < MAX_HISTORY_SESSION_PAGES; page += 1) {
        const listed = await client.listSessions({
          limit: 100,
          ...(cursor ? { cursor } : {}),
        });
        sessions.push(...listed.sessions);
        const next = listed.nextCursor ?? null;
        if (!next || seenCursors.has(next)) break;
        seenCursors.add(next);
        cursor = next;
      }
      const nextCursors: Record<string, string> = {};
      const fetched = await Promise.all(
        sessions.map(async (session) => {
          try {
            const detail = await client.getSessionMessages(session.id, { limit: 200 });
            if (detail.nextCursor) nextCursors[session.id] = detail.nextCursor;
            return { session: detail.session, messages: detail.messages } satisfies RemoteSessionBundle;
          } catch (error) {
            // 会话在列表中后、拉取前被删除：跳过该会话，不影响其他历史。
            if (error instanceof ApiError && error.status === 404) return null;
            throw error;
          }
        }),
      );
      const bundles = fetched.filter((item): item is RemoteSessionBundle => item !== null);
      let stats = {
        remoteSessions: bundles.length,
        addedSessions: 0,
        updatedSessions: 0,
        addedMessages: 0,
        updatedMessages: 0,
        skippedSessions: 0,
      };
      updateState((current) => {
        const merged = mergeRemoteHistory(current, bundles);
        stats = merged.stats;
        return merged.state;
      });
      historyCursorsRef.current = nextCursors;
      setHistoryCursors(nextCursors);
      setOlderMessagesError(null);
      setHistorySync({
        status: 'success',
        lastSyncedAt: new Date().toISOString(),
        remoteSessions: stats.remoteSessions,
        addedSessions: stats.addedSessions,
        updatedSessions: stats.updatedSessions,
        addedMessages: stats.addedMessages,
        updatedMessages: stats.updatedMessages,
        error: null,
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setHistorySync((current) => ({ ...current, status: 'idle', error: null }));
        return;
      }
      const message = error instanceof Error ? error.message : '同步失败，请重试';
      setHistorySync((current) => ({ ...current, status: 'error', error: message }));
    } finally {
      historySyncingRef.current = false;
    }
  }, [client, updateState]);

  /** 按游标加载当前云端会话更早的消息（每页 200 条），幂等合并进本机历史。 */
  function loadOlderMessages() {
    if (olderMessagesLoadingRef.current) return;
    const currentSession = getCurrentSession(stateRef.current);
    const serverSessionId = currentSession.serverSessionId;
    const cursor = serverSessionId ? historyCursorsRef.current[serverSessionId] : undefined;
    if (!serverSessionId || !cursor) {
      showToast('已到达该会话最早的消息');
      return;
    }
    if (!requireLogin('登录后加载更早的云端消息', () => loadOlderMessages())) return;
    olderMessagesLoadingRef.current = true;
    setOlderMessagesLoading(true);
    setOlderMessagesError(null);
    void (async () => {
      try {
        const detail = await client.getSessionMessages(serverSessionId, { limit: 200, cursor });
        const nextCursors = { ...historyCursorsRef.current };
        if (detail.nextCursor) nextCursors[serverSessionId] = detail.nextCursor;
        else delete nextCursors[serverSessionId];
        historyCursorsRef.current = nextCursors;
        setHistoryCursors(nextCursors);
        let added = 0;
        updateState((current) => {
          const merged = mergeRemoteHistory(current, [
            { session: detail.session, messages: detail.messages },
          ]);
          added = merged.stats.addedMessages;
          return merged.state;
        });
        showToast(added > 0 ? `已加载 ${added} 条更早消息` : '没有更早的新消息');
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return;
        setOlderMessagesError(error instanceof Error ? error.message : '加载更早消息失败，请重试');
      } finally {
        olderMessagesLoadingRef.current = false;
        setOlderMessagesLoading(false);
      }
    })();
  }

  function updateGuestSession(next: GuestSessionResponse | null) {
    guestSessionRef.current = next;
    setGuestSession(next);
    void saveGuestSession(next).catch(() => undefined);
  }

  async function ensureGuestSession(): Promise<GuestSessionResponse> {
    const existing = guestSessionRef.current;
    if (guestSessionAvailable(existing)) return existing as GuestSessionResponse;
    const issued = await client.requestGuestSession();
    updateGuestSession(issued);
    return issued;
  }

  function markGuestTrialUsed(token: string) {
    const current = guestSessionRef.current;
    if (current && current.guestToken === token && current.remainingChats > 0) {
      updateGuestSession({ ...current, remainingChats: 0 });
    }
  }

  // 启动时恢复本机数据、会话令牌与游客体验会话
  useEffect(() => {
    let cancelled = false;
    void refreshConfig();
    void (async () => {
      const [savedState, savedAuth, savedGuest] = await Promise.all([
        loadAppState(),
        loadAuthSession(),
        loadGuestSession(),
      ]);
      if (cancelled) return;
      authRef.current = savedAuth;
      setAuth(savedAuth);
      guestSessionRef.current = savedGuest;
      setGuestSession(savedGuest);
      stateRef.current = savedState;
      setState(savedState);
      setHydrated(true);
      if (savedAuth) {
        void refreshQuota();
        void refreshSubscription();
        void syncHistory();
        void syncPersonalization({ silent: true });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshQuota, refreshSubscription, syncHistory, refreshConfig, syncPersonalization]);

  // 本机数据持久化（防抖；只保存白名单归一化后的安全字段）
  useEffect(() => {
    if (!hydrated) return;
    const timer = setTimeout(() => {
      void saveAppState(state).catch(() => undefined);
    }, 180);
    return () => clearTimeout(timer);
  }, [state, hydrated]);

  function requireLogin(reason: string, action?: () => void | Promise<void>): boolean {
    if (authRef.current) return true;
    pendingAuthActionRef.current = action ?? null;
    setLogin({ reason });
    return false;
  }

  function navigate(next: ScreenName) {
    setScreen(next);
    setSheet(null);
    if ((next === 'models' || next === 'me') && authRef.current) {
      void refreshQuota();
      void refreshSubscription();
    }
  }

  function openSheet(next: SheetState) {
    if (streamingRef.current && (next?.type === 'model' || next?.type === 'agent' || next?.type === 'sessions')) {
      showToast('正在生成中，先停止再切换', 'warn');
      return;
    }
    if (next?.type === 'upgrade' && authRef.current) void refreshSubscription();
    if (next?.type === 'sessions' && authRef.current) void syncHistory();
    setSheet(next);
  }

  function closeSheet() {
    setSheet(null);
  }

  function openAccountPage(page: Exclude<AccountPage, null>) {
    const reason = page === 'ledger' ? '登录后查看额度流水与扣费明细' : '登录后管理只读分享链接与撤销';
    if (!requireLogin(reason, () => setAccountPage(page))) return;
    setAccountPage(page);
  }

  function closeAccountPage() {
    setAccountPage(null);
  }

  function openPersonalization(page: 'hub' | 'persona' | 'quickCommands') {
    setSheet(null);
    setPersonalizationBack(personalizationPage === 'hub' && page !== 'hub' ? 'hub' : null);
    setPersonalizationPage(page);
    void refreshConfig();
    if (page === 'hub' && authRef.current) void syncPersonalization({ silent: true });
  }

  function closePersonalizationPage() {
    if (
      personalizationPage !== null &&
      personalizationPage !== 'hub' &&
      personalizationBack === 'hub'
    ) {
      setPersonalizationPage('hub');
      setPersonalizationBack(null);
      setP1Feature(null);
      return;
    }
    setPersonalizationPage(null);
    setPersonalizationBack(null);
    setP1Feature(null);
  }

  function openP1Feature(feature: P1FeatureKey) {
    setSheet(null);
    setPersonalizationBack(personalizationPage === 'hub' ? 'hub' : null);
    setP1Feature(feature);
    setPersonalizationPage('p1');
    void refreshConfig();
  }

  async function savePersona(input: PersonaInput): Promise<PersonalizationMutationResult> {
    const validation = validatePersonaInput(input);
    if (!validation.ok) {
      showToast(validation.issues[0]?.message ?? '人设校验失败', 'warn');
      return { ok: false };
    }
    const clean = validation.value;
    if (!authRef.current) {
      updateState((current) => saveLocalPersona(current, clean));
      setPersonalizationRevision((value) => value + 1);
      showToast('人设已保存（本机），下一轮生效');
      return { ok: true };
    }
    try {
      const response = await client.updatePersona({
        ...clean,
        baseVersion: stateRef.current.persona.version,
      });
      updateState((current) => ({ ...current, persona: response.persona }));
      setPersonalizationRevision((value) => value + 1);
      setPersonalizationSync({ status: 'success', lastSyncedAt: new Date().toISOString(), error: null });
      showToast('人设已保存，下一轮生效');
      return { ok: true };
    } catch (error) {
      if (isConflictError(error)) {
        const current = personaFromConflict(error);
        if (current) {
          setConfirm({
            title: '人设已在其他设备更新',
            message: `云端最新人设：${personaConflictSummary(current)}\n\n你的修改尚未保存，草稿仍保留。可载入云端最新版本，或保留草稿继续编辑后再保存。`,
            confirmText: '载入云端版本',
            cancelText: '保留草稿',
            onConfirm: () => {
              updateState((latest) => ({ ...latest, persona: current }));
              setPersonalizationRevision((value) => value + 1);
              showToast('已载入云端最新人设');
            },
          });
        } else {
          showToast('人设已在其他设备更新，请刷新后重试', 'warn');
        }
        return { ok: false, conflict: true };
      }
      showToast(error instanceof Error ? error.message : '保存人设失败，请重试', 'warn');
      return { ok: false };
    }
  }

  async function createQuickCommand(input: QuickCommandCreateRequest): Promise<PersonalizationMutationResult> {
    const clean: QuickCommandCreateRequest = {
      title: input.title.trim(),
      content: input.content.trim(),
      scope: input.scope,
    };
    if (!clean.title || !clean.content) {
      showToast('标题和内容不能为空', 'warn');
      return { ok: false };
    }
    if (!authRef.current) {
      if (stateRef.current.quickCommands.length >= QUICK_COMMAND_LIMIT) {
        showToast(`快捷指令最多 ${QUICK_COMMAND_LIMIT} 条，请先删除不用的模板`, 'warn');
        return { ok: false };
      }
      const result = createLocalQuickCommand(stateRef.current, clean);
      if (!result) {
        showToast(`快捷指令最多 ${QUICK_COMMAND_LIMIT} 条，请先删除不用的模板`, 'warn');
        return { ok: false };
      }
      updateState(() => result.state);
      setPersonalizationRevision((value) => value + 1);
      showToast('已添加快捷指令（本机）');
      return { ok: true };
    }
    try {
      const response = await client.createQuickCommand(clean);
      updateState((current) => ({
        ...current,
        quickCommands: sortQuickCommands([...current.quickCommands, response.item]).slice(0, QUICK_COMMAND_LIMIT),
      }));
      setPersonalizationRevision((value) => value + 1);
      setPersonalizationSync({ status: 'success', lastSyncedAt: new Date().toISOString(), error: null });
      showToast('已添加快捷指令');
      return { ok: true };
    } catch (error) {
      showToast(error instanceof Error ? error.message : '添加快捷指令失败，请重试', 'warn');
      return { ok: false };
    }
  }

  async function updateQuickCommand(
    id: string,
    input: QuickCommandUpdateRequest,
  ): Promise<PersonalizationMutationResult> {
    const existing = stateRef.current.quickCommands.find((item) => item.id === id);
    if (!existing) {
      showToast('快捷指令不存在或已删除', 'warn');
      return { ok: false };
    }
    if (!authRef.current) {
      const result = updateLocalQuickCommand(stateRef.current, id, {
        ...(input.title !== undefined ? { title: input.title.trim() } : {}),
        ...(input.content !== undefined ? { content: input.content.trim() } : {}),
        ...(input.scope !== undefined ? { scope: input.scope } : {}),
      });
      if (!result) {
        showToast('快捷指令不存在或已删除', 'warn');
        return { ok: false };
      }
      updateState(() => result.state);
      setPersonalizationRevision((value) => value + 1);
      showToast('已保存快捷指令（本机）');
      return { ok: true };
    }
    try {
      const response = await client.updateQuickCommand(id, {
        ...input,
        baseVersion: existing.version,
      });
      updateState((current) => ({
        ...current,
        quickCommands: sortQuickCommands(
          current.quickCommands.map((item) => (item.id === id ? response.item : item)),
        ),
      }));
      setPersonalizationRevision((value) => value + 1);
      setPersonalizationSync({ status: 'success', lastSyncedAt: new Date().toISOString(), error: null });
      showToast('已保存快捷指令');
      return { ok: true };
    } catch (error) {
      if (isConflictError(error)) {
        const current = quickCommandFromConflict(error);
        if (current) {
          setConfirm({
            title: '快捷指令已在其他设备更新',
            message: `云端最新版本：${quickCommandConflictSummary(current)}\n\n你的修改尚未保存，草稿仍保留。可载入云端最新版本，或保留草稿继续编辑后再保存。`,
            confirmText: '载入云端版本',
            cancelText: '保留草稿',
            onConfirm: () => {
              updateState((latest) => ({
                ...latest,
                quickCommands: sortQuickCommands(
                  latest.quickCommands.map((item) => (item.id === current.id ? current : item)),
                ),
              }));
              setPersonalizationRevision((value) => value + 1);
              showToast('已载入云端最新快捷指令');
            },
          });
        } else {
          showToast('快捷指令已在其他设备更新，请刷新后重试', 'warn');
        }
        return { ok: false, conflict: true };
      }
      showToast(error instanceof Error ? error.message : '保存快捷指令失败，请重试', 'warn');
      return { ok: false };
    }
  }

  async function deleteQuickCommand(id: string): Promise<boolean> {
    if (!authRef.current) {
      const result = removeLocalQuickCommand(stateRef.current, id);
      if (!result.removed) {
        showToast('快捷指令不存在或已删除', 'warn');
        return false;
      }
      updateState(() => result.state);
      setPersonalizationRevision((value) => value + 1);
      showToast('已删除快捷指令（本机）');
      return true;
    }
    try {
      await client.deleteQuickCommand(id);
      updateState((current) => ({
        ...current,
        quickCommands: current.quickCommands.filter((item) => item.id !== id),
      }));
      setPersonalizationRevision((value) => value + 1);
      showToast('已删除快捷指令');
      return true;
    } catch (error) {
      showToast(error instanceof Error ? error.message : '删除快捷指令失败，请重试', 'warn');
      return false;
    }
  }

  function askDeleteQuickCommand(id: string, title: string) {
    const item = stateRef.current.quickCommands.find((candidate) => candidate.id === id);
    if (!item) return;
    setConfirm({
      title: '删除这条快捷指令？',
      message: `「${title}」删除后不可恢复${authRef.current ? '，并会同步删除账号下的该模板' : '（仅本机）'}。`,
      confirmText: '删除',
      danger: true,
      onConfirm: async () => {
        await deleteQuickCommand(id);
      },
    });
  }

  async function fetchQuotaLedger(query?: number | ListQuotaLedgerQuery): Promise<QuotaLedgerResponse> {
    if (!authRef.current) throw new ApiError('UNAUTHORIZED', '请先登录后查看额度流水', { status: 401 });
    return client.getQuotaLedger(query);
  }

  async function fetchShares(): Promise<ShareListResponse> {
    if (!authRef.current) throw new ApiError('UNAUTHORIZED', '请先登录后管理分享', { status: 401 });
    return client.listShares();
  }

  function copyShareLink(url: string) {
    void copyText(url)
      .then(() => showToast('已复制分享链接'))
      .catch(() => showToast('复制失败', 'warn'));
  }

  function askRevokeShare(token: string, title: string, onRevoked?: () => void) {
    if (!requireLogin('登录后撤销分享链接', () => askRevokeShare(token, title, onRevoked))) return;
    setConfirm({
      title: '撤销分享链接？',
      message: `撤销「${title}」后，访客将无法继续访问该只读链接，且无法恢复；已复制出去的链接同样失效。`,
      confirmText: '撤销分享',
      danger: true,
      onConfirm: async () => {
        await client.revokeShare(token);
        showToast('已撤销分享链接');
        onRevoked?.();
      },
    });
  }

  function openShareSheet(target: ShareSheetTarget) {
    if (streamingRef.current) {
      showToast('正在生成中，先停止再分享', 'warn');
      return;
    }
    setSheet({ type: 'share', target });
  }

  function shareCurrentConversation() {
    if (streamingRef.current) {
      showToast('正在生成中，先停止再分享', 'warn');
      return;
    }
    if (!requireLogin('登录后可生成只读分享链接', () => openShareSheet({ kind: 'session' }))) return;
    openShareSheet({ kind: 'session' });
  }

  function shareMessage(messageId: string) {
    if (streamingRef.current) {
      showToast('正在生成中，先停止再分享', 'warn');
      return;
    }
    const target: ShareSheetTarget = { kind: 'message', messageId };
    if (!requireLogin('登录后可生成只读分享链接', () => openShareSheet(target))) return;
    openShareSheet(target);
  }

  function setShareHideAttachments(value: boolean) {
    setShareHideAttachmentsState(value);
  }

  function startShareRequest(target: ShareSheetTarget, hideAttachments: boolean) {
    if (sharingRef.current) return;
    const current = getCurrentSession(stateRef.current);
    const input =
      target.kind === 'session'
        ? buildShareRequestFromSession(current, { hideAttachments })
        : buildShareRequestForMessage(current, target.messageId, { hideAttachments });
    if (!input) {
      showToast(target.kind === 'session' ? '当前会话还没有可分享的内容' : '这条消息没有可分享的文本', 'warn');
      return;
    }
    sharingRef.current = true;
    setSharing(true);
    void (async () => {
      try {
        const created = await client.createShare(input);
        let copied = false;
        try {
          await copyText(created.url);
          copied = true;
        } catch {
          copied = false;
        }
        showToast(copied ? '已生成只读分享链接并复制到剪贴板' : '已生成只读分享链接，可在「我的 → 我的分享」查看');
        setSheet(null);
      } catch (error) {
        showToast(error instanceof Error ? error.message : '生成分享链接失败，请重试', 'warn');
      } finally {
        sharingRef.current = false;
        setSharing(false);
      }
    })();
  }

  function confirmShare() {
    if (sheet?.type !== 'share') return;
    const target = sheet.target;
    const hideAttachments = shareHideAttachments;
    if (!requireLogin('登录后可生成只读分享链接', () => startShareRequest(target, hideAttachments))) return;
    startShareRequest(target, hideAttachments);
  }

  function openConfig(modelId?: string) {
    if (streamingRef.current) {
      showToast('正在生成中，先停止再配置', 'warn');
      return;
    }
    const open = () => {
      setSheet(null);
      setConfigTarget(modelId ? { modelId } : {});
    };
    if (!requireLogin('登录后配置自有模型；密钥只保存在本机', open)) return;
    open();
  }

  function closeConfig() {
    setConfigTarget(null);
  }

  function openLogin(reason?: string) {
    pendingAuthActionRef.current = null;
    setLogin(reason ? { reason } : {});
  }

  function closeLogin() {
    pendingAuthActionRef.current = null;
    setLogin(null);
  }

  function onLoginSuccess(session: AuthSessionResponse) {
    authRef.current = session;
    setAuth(session);
    setLogin(null);
    setHistorySync(createHistorySyncState());
    historyCursorsRef.current = {};
    setHistoryCursors({});
    setOlderMessagesError(null);
    void refreshQuota();
    void refreshSubscription();
    void syncHistory();
    void syncPersonalization();
    const pending = pendingAuthActionRef.current;
    pendingAuthActionRef.current = null;
    if (pending) {
      Promise.resolve(pending()).catch((error: unknown) => {
        showToast(error instanceof Error ? error.message : '操作失败，请重试', 'warn');
      });
    }
  }

  async function requestLoginCode(input: AuthCodeRequest): Promise<AuthCodeResponse> {
    return client.requestCode(input);
  }

  async function verifyLoginCode(input: AuthVerifyRequest): Promise<AuthSessionResponse> {
    const session = await client.verify(input);
    onLoginSuccess(session);
    return session;
  }

  async function logout() {
    if (streamingRef.current) {
      showToast('正在生成中，先停止再退出登录', 'warn');
      return;
    }
    await client.logout();
    authRef.current = null;
    setAuth(null);
    setSubscription(null);
    setAccountPage(null);
    setPersonalizationPage(null);
    setPersonalizationBack(null);
    setP1Feature(null);
    setPersonalizationSync({ status: 'idle', lastSyncedAt: null, error: null });
    setHistorySync(createHistorySyncState());
    historyCursorsRef.current = {};
    setHistoryCursors({});
    setOlderMessagesError(null);
    updateState((current) =>
      resetPersonalizationState(clearServerSessionBindings(setQuota(current, null))),
    );
    setPersonalizationRevision((value) => value + 1);
    showToast('已退出登录');
  }

  function closeConfirm() {
    if (!confirmBusy) setConfirm(null);
  }

  async function acceptConfirm() {
    const current = confirm;
    if (!current) return;
    setConfirmBusy(true);
    setConfirm(null);
    try {
      await current.onConfirm();
    } catch (error) {
      showToast(error instanceof Error ? error.message : '操作失败，请重试', 'warn');
    } finally {
      setConfirmBusy(false);
    }
  }

  function selectModel(ref: ModelRef) {
    if (streamingRef.current) {
      showToast('正在生成中，先停止再切换', 'warn');
      return;
    }
    const current = stateRef.current;
    const resolved = resolveModel(current, ref);
    if (resolved.source !== 'builtin') {
      if (!requireLogin('登录后可使用自有模型', () => selectModel(ref))) return;
    }
    if (sameModelRef(current.currentModel, resolved.ref)) {
      setSheet(null);
      return;
    }
    updateState((latest) => selectModelState(latest, resolved.ref));
    setSheet(null);
    showToast(`已切换为 ${resolved.name}`);
  }

  function selectAgent(agentId: AgentId) {
    if (streamingRef.current) {
      showToast('正在生成中，先停止再切换', 'warn');
      return;
    }
    const agent = getAgent(agentId);
    updateState((current) => selectAgentState(current, agentId));
    setSheet(null);
    setScreen('chat');
    showToast(`已切换到 ${agent.name}`);
  }

  function askSelectP1() {
    showToast('写作助手在 P1 规划中，暂不可用', 'warn');
  }

  function createNewSession() {
    if (streamingRef.current) {
      showToast('正在生成中，先停止再新建会话', 'warn');
      return;
    }
    updateState((current) => createSessionState(current, current.currentAgent).state);
    setSheet(null);
    showToast('已新建会话');
  }

  function switchSession(sessionId: string) {
    if (streamingRef.current) {
      showToast('正在生成中，先停止再切换会话', 'warn');
      return;
    }
    updateState((current) => switchSessionState(current, current.currentAgent, sessionId));
    setSheet(null);
    showToast('已切换会话');
  }

  function askClearCurrentSession() {
    if (streamingRef.current) {
      showToast('正在生成中，先停止再清空', 'warn');
      return;
    }
    const session = getCurrentSession(stateRef.current);
    const agent = getAgent(stateRef.current.currentAgent);
    setSheet(null);
    setConfirm({
      title: '清空当前对话？',
      message: `只清空「${agent.name}」当前会话的消息，其他会话与智能体不受影响。`,
      confirmText: '清空对话',
      danger: true,
      onConfirm: () => {
        updateState((current) => clearSessionMessagesState(current, session.id));
        showToast('已清空当前对话');
      },
    });
  }

  async function exportConversation() {
    const session = getCurrentSession(stateRef.current);
    try {
      const markdown = buildConversationMarkdown(session);
      const result = await shareTextExport(`conversation-${dateStamp()}.md`, markdown, 'text/markdown');
      showToast(result.mode === 'shared' ? '已导出当前对话（不含密钥）' : '对话已复制到剪贴板');
    } catch {
      showToast('导出失败，请重试', 'warn');
    }
  }

  function toggleWebSearch() {
    const agent = stateRef.current.currentAgent;
    if (agent === 'research') {
      showToast('研究助手默认开启联网');
      return;
    }
    if (agent === 'document') {
      showToast('文档助手基于已添加文件回答，不使用联网搜索');
      return;
    }
    const next = !stateRef.current.webSearch.general;
    updateState((current) => setWebSearchEnabled(current, 'general', next));
    showToast(next ? '已开启联网搜索' : '已关闭联网搜索');
  }

  function stop() {
    const active = streamingRef.current;
    if (!active) return;
    active.controller.abort();
  }

  function openQuotaConfirm(input: {
    modelId: BuiltinModelId;
    estimate?: { min: number; max: number };
    remaining?: number | null;
    onConfirm: () => void | Promise<void>;
  }) {
    const model = getBuiltinModel(input.modelId);
    const remaining = input.remaining ?? stateRef.current.quota?.remaining ?? null;
    setConfirm({
      title: '确认本次额度消耗',
      message: quotaConfirmMessage({
        modelName: model.name,
        estimate: input.estimate ?? model.estimate,
        remaining,
      }),
      confirmText: '确认并继续',
      onConfirm: input.onConfirm,
    });
  }

  function requestSwitchBuiltinForTask(input: { text: string; replaceAssistantId?: string; attachmentIds?: string[] }) {
    const current = stateRef.current;
    const agent = current.currentAgent;
    const targetId = agentDefaultBuiltinId(agent);
    const target = getBuiltinModel(targetId);
    const resolved = resolveModel(current, current.currentModel);
    const remaining = current.quota?.remaining ?? null;
    setConfirm({
      title: '切换到内置模型？',
      message: `${agent === 'research' ? '研究' : '文档'}任务由内置模型在 YAI 云执行。当前模型「${resolved.name}」将切换到 ${target.name}，预计消耗 ${formatEstimate(target.estimate)}${remaining !== null ? `，当前剩余 ${remaining} 点` : ''}。确认后发送。`,
      confirmText: '切换并发送',
      onConfirm: async () => {
        updateState((latest) => selectModelState(latest, { source: 'builtin', id: targetId }));
        showToast(`已切换到 ${target.name}`);
        await performSend({ ...input, confirmEstimate: true });
      },
    });
  }

  function requestSwitchBuiltinForFiles(action: () => void | Promise<void>, title = '切换到内置模型使用文件？') {
    const current = stateRef.current;
    const targetId = agentDefaultBuiltinId(current.currentAgent);
    const target = getBuiltinModel(targetId);
    const resolved = resolveModel(current, current.currentModel);
    const remaining = current.quota?.remaining ?? null;
    setConfirm({
      title,
      message: `当前模型「${resolved.name}」P0 仅支持文本对话，不支持图片 / 文件。将切换到 ${target.name}（预计消耗 ${formatEstimate(target.estimate)}${remaining !== null ? `，当前剩余 ${remaining} 点` : ''}）。`,
      confirmText: '切换并继续',
      onConfirm: async () => {
        updateState((latest) => selectModelState(latest, { source: 'builtin', id: targetId }));
        showToast(`已切换到 ${target.name}`);
        await action();
      },
    });
  }

  function send(text: string) {
    const prompt = text.trim();
    if (!prompt) {
      showToast('先输入一个问题', 'warn');
      return;
    }
    if (streamingRef.current) {
      showToast('正在生成中，先停止当前回答', 'warn');
      return;
    }
    if (!authRef.current) {
      const current = stateRef.current;
      const resolved = resolveModel(current, current.currentModel);
      const guestAllowed = current.currentAgent === 'general' && resolved.source === 'builtin';
      if (!guestAllowed) {
        if (!requireLogin('登录后可使用研究与文档助手、自有模型与文件', () => performSend({ text: prompt }))) return;
      } else if (guestSessionRef.current && guestSessionRef.current.remainingChats <= 0) {
        if (!requireLogin('游客体验已用完，登录后继续对话并同步历史', () => performSend({ text: prompt }))) return;
      }
    }
    void performSend({ text: prompt });
  }

  function regenerate(messageId: string) {
    if (streamingRef.current) {
      showToast('正在生成中', 'warn');
      return;
    }
    if (!requireLogin('登录后可重新生成或继续历史对话', () => performSend({ text: '', replaceAssistantId: messageId }))) return;
    void performSend({ text: '', replaceAssistantId: messageId });
  }

  function retry(message: ChatMessageItem) {
    if (streamingRef.current) {
      showToast('正在生成中', 'warn');
      return;
    }
    if (!authRef.current) {
      if (!requireLogin('登录后可重试并同步历史', () => performSend({ text: '', replaceAssistantId: message.id }))) return;
      return;
    }
    if (message.error?.code === ERROR_CODES.QUOTA_EXHAUSTED) {
      setSheet({ type: 'quota' });
      return;
    }
    if (message.error?.code === ERROR_CODES.QUOTA_CONFIRM_REQUIRED) {
      const current = stateRef.current;
      const resolved = resolveModel(current, current.currentModel);
      const modelId: BuiltinModelId = resolved.builtinId ?? agentDefaultBuiltinId(current.currentAgent);
      openQuotaConfirm({
        modelId,
        estimate: builtinEstimate(modelId),
        remaining: current.quota?.remaining ?? null,
        onConfirm: () => performSend({ text: '', replaceAssistantId: message.id, confirmEstimate: true }),
      });
      return;
    }
    void performSend({ text: '', replaceAssistantId: message.id });
  }

  function handleErrorAction(action: ErrorAction, message: ChatMessageItem) {
    switch (action) {
      case 'retry':
        retry(message);
        return;
      case 'edit_config': {
        const ref = message.modelRef;
        openConfig(ref && (ref.source === 'custom' || ref.source === 'local') ? ref.id : undefined);
        return;
      }
      case 'switch_builtin': {
        const current = stateRef.current;
        const targetId = agentDefaultBuiltinId(current.currentAgent);
        const target = getBuiltinModel(targetId);
        const remaining = current.quota?.remaining ?? null;
        setConfirm({
          title: '切换到内置模型？',
          message: `将显式切换到 ${target.name}，预计消耗 ${formatEstimate(target.estimate)}${remaining !== null ? `，当前剩余 ${remaining} 点` : ''}。不会自动发送或扣费；切换后可在失败消息上点击「重试」。`,
          confirmText: '切换内置模型',
          onConfirm: () => {
            updateState((latest) => selectModelState(latest, { source: 'builtin', id: targetId }));
            showToast(`已切换到 ${target.name}，可在原消息上重试`);
          },
        });
        return;
      }
      case 'use_own_model':
        setSheet(null);
        if (stateRef.current.customModels.length > 0) setSheet({ type: 'model' });
        else openConfig();
        return;
      case 'upgrade_pro':
        setSheet({ type: 'upgrade' });
        return;
      case 'confirm_estimate':
        retry(message);
        return;
      case 'add_files':
        pickAndUploadDocument();
        return;
      default:
        return;
    }
  }

  async function performBuiltinSend(
    input: {
      text: string;
      replaceAssistantId?: string;
      reuseUserMessage?: boolean;
      regenerateOf?: string;
      confirmEstimate?: boolean;
    },
    defaultAttachmentIds: string[],
    modelId: BuiltinModelId,
  ) {
    const initialSession = getCurrentSession(stateRef.current);
    if (!initialSession) return;
    let text = input.text;
    let attachmentIds = defaultAttachmentIds;
    let regenerateOf = input.regenerateOf;
    let reuseUserMessage = input.reuseUserMessage ?? false;

    // 游客首次内置通用对话：先取得游客会话（1 次体验），失败则不改动消息状态
    let guestToken: string | null = null;
    if (!authRef.current) {
      try {
        guestToken = (await ensureGuestSession()).guestToken;
      } catch (error) {
        showToast(error instanceof Error ? error.message : '游客体验会话创建失败，请稍后重试', 'warn');
        return;
      }
    }

    if (input.replaceAssistantId) {
      const prep = prepareRegenerate(stateRef.current, initialSession.id, input.replaceAssistantId);
      if (!prep) return;
      updateState(() => prep.state);
      text = prep.prompt;
      attachmentIds = prep.attachmentIds ?? attachmentIds;
      regenerateOf = prep.regenerateOf;
      reuseUserMessage = true;
    }

    if (!reuseUserMessage) {
      const appended = appendUserMessage(stateRef.current, initialSession.id, {
        text,
        ...(attachmentIds.length > 0 ? { attachmentIds } : {}),
      });
      updateState(() => appended.state);
    }

    const session = getSession(stateRef.current, initialSession.id);
    if (!session) return;
    const history = buildChatHistory(stateRef.current, session.id);
    if (history.length === 0) {
      showToast('请先输入内容', 'warn');
      return;
    }

    let serverSessionId = session.serverSessionId;
    if (!serverSessionId) {
      serverSessionId = newServerSessionId();
      const sid = serverSessionId;
      updateState((current) => setSessionServerSessionId(current, session.id, sid));
    }

    const began = beginAssistantMessage(stateRef.current, session.id, {
      modelRef: { source: 'builtin', id: modelId },
      modelSource: 'builtin',
    });
    updateState(() => began.state);

    const controller = new AbortController();
    streamingRef.current = { sessionId: session.id, messageId: began.messageId, controller };
    setStreaming(true);

    const agentId = session.agentId;
    const webSearch =
      agentId === 'research' ? true : agentId === 'general' ? stateRef.current.webSearch.general : undefined;
    const request: BuiltinChatRequest = {
      sessionId: serverSessionId,
      agentId,
      modelId,
      messages: history,
      ...(webSearch ? { webSearch: true } : {}),
      ...(agentId !== 'research' && attachmentIds.length > 0 ? { attachmentIds } : {}),
      ...(input.confirmEstimate ? { confirmEstimate: true } : {}),
      ...(regenerateOf ? { regenerateOf } : {}),
    };

    let guestStarted = false;
    try {
      let result: { aborted: boolean } | null = null;
      let retrySessionId = serverSessionId;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const attemptRequest = attempt === 0 ? request : { ...request, sessionId: retrySessionId };
        try {
          const handlers: StreamChatHandlers = {
            signal: controller.signal,
            onEvent: (event: ChatStreamEvent) => {
              if (event.type === 'message.started') guestStarted = true;
              updateState((current) => applyStreamEvent(current, session.id, began.messageId, event));
            },
          };
          result = guestToken
            ? await client.streamGuestChat(attemptRequest, guestToken, handlers)
            : await client.streamChat(attemptRequest, handlers);
          break;
        } catch (streamError) {
          // 切换账号后旧的服务端会话 id 可能不属于当前用户：换新会话 id 重试一次
          if (
            attempt === 0 &&
            !guestToken &&
            streamError instanceof ApiError &&
            streamError.code === ERROR_CODES.NOT_FOUND &&
            !controller.signal.aborted
          ) {
            retrySessionId = newServerSessionId();
            updateState((current) => setSessionServerSessionId(current, session.id, retrySessionId));
            continue;
          }
          throw streamError;
        }
      }
      if (!result) throw new ApiError(ERROR_CODES.INTERNAL_ERROR, '发送失败，请重试', { status: 500 });
      if (result.aborted) {
        updateState((current) =>
          finishAssistantMessage(current, session.id, began.messageId, { finishReason: 'stopped' }),
        );
        showToast('已停止生成，保留已生成内容');
        if (guestToken) markGuestTrialUsed(guestToken);
        else setTimeout(() => void refreshQuota(), 600);
      } else {
        const finalMessage = getSession(stateRef.current, session.id)?.messages.find((m) => m.id === began.messageId);
        if (finalMessage?.status === 'streaming') {
          updateState((current) =>
            finishAssistantMessage(current, session.id, began.messageId, { finishReason: 'stop' }),
          );
        }
        if (guestToken) {
          markGuestTrialUsed(guestToken);
          showToast('游客体验已使用，登录后可保存历史并继续对话');
        } else {
          void refreshQuota();
        }
      }
    } catch (error) {
      if (isAbortError(error)) {
        updateState((current) =>
          finishAssistantMessage(current, session.id, began.messageId, { finishReason: 'stopped' }),
        );
        showToast('已停止生成，保留已生成内容');
        if (guestToken) markGuestTrialUsed(guestToken);
        else setTimeout(() => void refreshQuota(), 600);
      } else if (error instanceof ApiError) {
        if (
          guestToken &&
          (error.code === ERROR_CODES.GUEST_CHAT_EXHAUSTED || error.code === ERROR_CODES.UNAUTHORIZED)
        ) {
          markGuestTrialUsed(guestToken);
          const chatError = chatErrorFromApi(error, []);
          updateState((current) => failAssistantMessage(current, session.id, began.messageId, chatError));
          pendingAuthActionRef.current = () =>
            performSend({ text: '', replaceAssistantId: began.messageId, attachmentIds });
          setLogin({ reason: '登录后继续对话并同步历史' });
          showToast('游客体验已用完，登录后继续', 'warn');
        } else if (error.code === ERROR_CODES.QUOTA_CONFIRM_REQUIRED) {
          const details = parseQuotaErrorDetails(error.details);
          const chatError = chatErrorFromApi(error, ['confirm_estimate', 'use_own_model', 'upgrade_pro']);
          updateState((current) => failAssistantMessage(current, session.id, began.messageId, chatError));
          openQuotaConfirm({
            modelId,
            ...(details.estimate ? { estimate: details.estimate } : {}),
            remaining: details.remaining ?? stateRef.current.quota?.remaining ?? null,
            onConfirm: () =>
              performSend({
                text: '',
                replaceAssistantId: began.messageId,
                confirmEstimate: true,
                attachmentIds,
              }),
          });
        } else if (error.code === ERROR_CODES.QUOTA_EXHAUSTED) {
          const details = parseQuotaErrorDetails(error.details);
          const chatError = chatErrorFromApi(error, ['use_own_model', 'upgrade_pro']);
          updateState((current) => failAssistantMessage(current, session.id, began.messageId, chatError));
          setSheet({ type: 'quota', details });
          showToast('内置额度不足，请切换自有模型或升级 Pro', 'warn');
        } else {
          const chatError = chatErrorFromApi(error);
          updateState((current) => failAssistantMessage(current, session.id, began.messageId, chatError));
          showToast(error.message, 'warn');
        }
      } else {
        const message = error instanceof Error ? error.message : '发送失败，请重试';
        updateState((current) =>
          failAssistantMessage(current, session.id, began.messageId, {
            code: 'NETWORK',
            message,
            retryable: true,
            actions: ['retry'],
          }),
        );
        showToast(message, 'warn');
      }
    } finally {
      if (guestToken && guestStarted) markGuestTrialUsed(guestToken);
      if (streamingRef.current?.messageId === began.messageId) {
        streamingRef.current = null;
        setStreaming(false);
      }
    }
  }

  async function performByokSend(
    input: {
      text: string;
      replaceAssistantId?: string;
      reuseUserMessage?: boolean;
      confirmEstimate?: boolean;
    },
    defaultAttachmentIds: string[],
  ) {
    const resolvedNow = resolveModel(stateRef.current, stateRef.current.currentModel);
    if (resolvedNow.source === 'builtin') {
      await performBuiltinSend(input, defaultAttachmentIds, resolvedNow.builtinId ?? 'builtin-fast');
      return;
    }
    const meta = resolvedNow.meta;
    if (!meta) return;

    const initialSession = getCurrentSession(stateRef.current);
    if (!initialSession) return;
    let text = input.text;
    let attachmentIds = defaultAttachmentIds;
    let reuseUserMessage = input.reuseUserMessage ?? false;
    if (input.replaceAssistantId) {
      const prep = prepareRegenerate(stateRef.current, initialSession.id, input.replaceAssistantId);
      if (!prep) return;
      updateState(() => prep.state);
      text = prep.prompt;
      attachmentIds = prep.attachmentIds ?? attachmentIds;
      reuseUserMessage = true;
    }
    if (!reuseUserMessage) {
      const appended = appendUserMessage(stateRef.current, initialSession.id, {
        text,
        ...(attachmentIds.length > 0 ? { attachmentIds } : {}),
      });
      updateState(() => appended.state);
    }
    const session = getSession(stateRef.current, initialSession.id);
    if (!session) return;
    const history = buildByokHistory(stateRef.current, session.id);
    if (history.length === 0) {
      showToast('请先输入内容', 'warn');
      return;
    }

    // 直连前用共享 PromptAssembler 组装 system（安全 → 通用契约 → 人设 → 风格）；
    // 人设文本会随请求发给用户自有服务商，不经过 YAI 服务端，也不复制 Key。
    const promptInput = { agentId: session.agentId, persona: stateRef.current.persona };
    const assembled = prepareByokPrompt(promptInput);
    const promptMeta = promptMetaFromAssembled(assembled);

    const began = beginAssistantMessage(stateRef.current, session.id, {
      modelRef: { source: meta.source, id: meta.id },
      modelName: meta.name,
      modelSource: meta.source,
      meta: promptMeta,
    });
    updateState(() => began.state);

    const controller = new AbortController();
    streamingRef.current = { sessionId: session.id, messageId: began.messageId, controller };
    setStreaming(true);

    let apiKey = '';
    try {
      apiKey = (await loadModelKey(meta.id)) ?? '';
    } catch {
      apiKey = '';
    }
    const preset = getProviderPreset(meta.providerId);
    if (preset.keyRequired && !apiKey.trim()) {
      const failure: ChatError = {
        code: 'VALIDATION',
        message: '缺少本机保存的 API Key，请编辑配置后重新测试并保存',
        retryable: false,
        actions: ['edit_config', 'switch_builtin'],
      };
      updateState((current) => failAssistantMessage(current, session.id, began.messageId, failure));
      streamingRef.current = null;
      setStreaming(false);
      showToast(failure.message, 'warn');
      return;
    }

    try {
      await streamChatOnDevice(
        {
          providerId: meta.providerId,
          name: meta.name,
          baseUrl: meta.baseUrl,
          model: meta.model,
          apiKey,
        },
        history,
        {
          signal: controller.signal,
          prompt: promptInput,
          onDelta: (chunk) => {
            updateState((current) => appendMessageDelta(current, session.id, began.messageId, chunk));
          },
        },
      );
      updateState((current) =>
        finishAssistantMessage(current, session.id, began.messageId, { finishReason: 'stop' }),
      );
    } catch (error) {
      if (isAbortError(error) || (error instanceof ByokError && error.code === 'ABORTED')) {
        updateState((current) =>
          finishAssistantMessage(current, session.id, began.messageId, { finishReason: 'stopped' }),
        );
        showToast('已停止生成，保留已生成内容');
      } else {
        const failure = chatErrorFromByok(error);
        updateState((current) => failAssistantMessage(current, session.id, began.messageId, failure));
        showToast(failure.message, 'warn');
      }
    } finally {
      if (streamingRef.current?.messageId === began.messageId) {
        streamingRef.current = null;
        setStreaming(false);
      }
    }
  }

  async function performSend(input: {
    text: string;
    replaceAssistantId?: string;
    reuseUserMessage?: boolean;
    regenerateOf?: string;
    confirmEstimate?: boolean;
    attachmentIds?: string[];
  }) {
    const current = stateRef.current;
    const session = getCurrentSession(current);
    if (!session) return;
    const agent = current.currentAgent;
    const resolved = resolveModel(current, current.currentModel);
    const sessionDocIds = session.documents.map((doc) => doc.id);
    const readyDocIds = session.documents.filter((doc) => doc.status === 'ready').map((doc) => doc.id);
    let attachmentIds =
      input.attachmentIds ??
      (agent === 'research' ? [] : agent === 'document' ? sessionDocIds : readyDocIds);

    // 文档助手：本地没有文件时直接引导添加，避免服务端按未绑定附件扩大文件范围
    if (agent === 'document' && !input.attachmentIds && attachmentIds.length === 0 && input.replaceAssistantId) {
      const index = session.messages.findIndex((message) => message.id === input.replaceAssistantId);
      for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
        const candidate = session.messages[cursor];
        if (candidate?.role === 'user') {
          attachmentIds = candidate.attachmentIds ?? [];
          break;
        }
      }
    }
    if (agent === 'document' && attachmentIds.length === 0) {
      showToast('请先添加 PDF / Word / TXT 文件后再提问', 'warn');
      return;
    }

    // P0 边界：研究 / 文档任务必须由内置模型执行，进入前显式确认切换
    if ((agent === 'research' || agent === 'document') && resolved.source !== 'builtin') {
      requestSwitchBuiltinForTask({ ...input, attachmentIds });
      return;
    }
    // P0 边界：自有 / 本地模型仅文本，携带文件时显式确认切换内置
    if (resolved.source !== 'builtin' && attachmentIds.length > 0) {
      requestSwitchBuiltinForFiles(() => performSend({ ...input, confirmEstimate: true, attachmentIds }));
      return;
    }
    if (resolved.source === 'builtin') {
      await performBuiltinSend(
        input,
        attachmentIds,
        resolved.builtinId ?? agentDefaultBuiltinId(agent),
      );
    } else {
      await performByokSend(input, attachmentIds);
    }
  }

  function copyMessage(text: string) {
    void copyText(text)
      .then(() => showToast('已复制回答'))
      .catch(() => showToast('复制失败', 'warn'));
  }

  async function exportMessage(text: string) {
    try {
      const result = await shareTextExport(`answer-${dateStamp()}.md`, text, 'text/markdown');
      showToast(result.mode === 'shared' ? '已导出回答' : '回答已复制到剪贴板');
    } catch {
      showToast('导出失败，请重试', 'warn');
    }
  }

  async function pickAndUploadDocumentInner() {
    if (uploadingRef.current) return;
    uploadingRef.current = true;
    setUploading(true);
    try {
      const asset = await pickDocumentAsset();
      if (!asset) return;
      const declaredSize = await pickedDocumentSize(asset);
      if (declaredSize > MAX_UPLOAD_BYTES) {
        showToast('单个文件不能超过 20MB', 'warn');
        return;
      }
      const bytes = await readPickedDocumentBytes(asset.uri);
      const check = validatePickedDocument({
        name: asset.name,
        mimeType: asset.mimeType ?? null,
        sizeBytes: bytes.length,
      });
      if (!check.ok) {
        showToast(check.message, 'warn');
        return;
      }
      const sessionId = getCurrentSession(stateRef.current).id;
      const presign = await client.presignUpload({
        name: asset.name,
        mime: check.mime,
        sizeBytes: bytes.length,
      });
      updateState((current) => attachDocumentState(current, sessionId, presign.attachment));
      await client.uploadContent(presign, bytes);
      try {
        const completed = await client.completeUpload(presign.attachment.id);
        updateState((current) => attachDocumentState(current, sessionId, completed.document));
        showToast('文件已就绪，可以针对文件提问');
      } catch (error) {
        const reason = error instanceof Error ? error.message : '索引失败，请重试';
        updateState((current) =>
          attachDocumentState(current, sessionId, {
            ...presign.attachment,
            status: 'failed',
            error: reason,
            updatedAt: new Date().toISOString(),
          }),
        );
        showToast(reason, 'warn');
      }
    } catch (error) {
      showToast(error instanceof Error ? error.message : '文件上传失败，请重试', 'warn');
    } finally {
      uploadingRef.current = false;
      setUploading(false);
    }
  }

  function pickAndUploadDocument() {
    if (uploadingRef.current) return;
    if (streamingRef.current) {
      showToast('正在生成中，先停止再添加文件', 'warn');
      return;
    }
    if (!requireLogin('登录后添加文件并索引', () => pickAndUploadDocumentInner())) return;
    const current = stateRef.current;
    if (current.currentAgent === 'research') {
      showToast('研究助手不支持本地上传附件', 'warn');
      return;
    }
    const resolved = resolveModel(current, current.currentModel);
    if (resolved.source !== 'builtin') {
      requestSwitchBuiltinForFiles(() => pickAndUploadDocumentInner());
      return;
    }
    void pickAndUploadDocumentInner();
  }

  async function retryDocument(document: DocumentSummary) {
    if (uploadingRef.current) return;
    if (!authRef.current) {
      requireLogin('登录后重试文件索引', () => retryDocument(document));
      return;
    }
    uploadingRef.current = true;
    setUploading(true);
    try {
      const sessionId = getCurrentSession(stateRef.current).id;
      const completed = await client.completeUpload(document.id);
      updateState((current) => attachDocumentState(current, sessionId, completed.document));
      showToast('文件已重新索引并可用');
    } catch (error) {
      const reason = error instanceof Error ? error.message : '索引失败，请重试';
      const sessionId = getCurrentSession(stateRef.current).id;
      updateState((current) =>
        attachDocumentState(current, sessionId, {
          ...document,
          status: 'failed',
          error: reason,
          updatedAt: new Date().toISOString(),
        }),
      );
      showToast(reason, 'warn');
    } finally {
      uploadingRef.current = false;
      setUploading(false);
    }
  }

  function removeSessionDocument(documentId: string) {
    const sessionId = getCurrentSession(stateRef.current).id;
    updateState((current) => removeDocumentState(current, sessionId, documentId));
    showToast('已从当前会话移除文件');
  }

  async function loadDocumentDetail(attachmentId: string): Promise<DocumentDetailResponse> {
    return client.getDocument(attachmentId);
  }

  async function saveCustomModel(input: SaveCustomModelInput) {
    if (!authRef.current) throw new Error('请先登录');
    const existing = input.id ? stateRef.current.customModels.find((model) => model.id === input.id) : undefined;
    const preset = getProviderPreset(input.providerId);
    const apiKey = input.apiKey.trim();
    if (preset.keyRequired && !apiKey && !existing) {
      throw new Error('请填写 API Key');
    }
    const id = existing?.id ?? createId('model');
    const meta: CustomModelMeta = {
      id,
      providerId: input.providerId,
      name: input.name.trim().slice(0, 80),
      baseUrl: normalizeBaseUrl(input.baseUrl),
      model: input.model.trim().slice(0, 128),
      source: preset.local ? 'local' : 'custom',
      status: 'connected',
    };
    if (apiKey) {
      await saveModelKey(id, apiKey);
    }
    updateState((current) => addCustomModelState(current, meta, { makeCurrent: true }));
    setConfigTarget(null);
    setScreen('chat');
    showToast(`已保存 ${meta.name}，并切换为当前模型`);
  }

  function deleteCustomModel(modelId: string) {
    if (streamingRef.current) {
      showToast('正在生成中，先停止再删除模型', 'warn');
      return;
    }
    const meta = stateRef.current.customModels.find((model) => model.id === modelId);
    if (!meta) return;
    const current = stateRef.current;
    const isCurrent =
      (current.currentModel.source === 'custom' || current.currentModel.source === 'local') &&
      current.currentModel.id === modelId;
    setConfirm({
      title: '删除这个模型？',
      message: `「${meta.name}」的连接配置和本机密钥（Keychain / Keystore）会一起删除。${isCurrent ? '删除后将回退到 YAI 极速，并保留当前对话上下文。' : ''}此操作无法恢复。`,
      confirmText: '删除模型',
      danger: true,
      onConfirm: async () => {
        try {
          await deleteModelKey(modelId);
        } catch {
          // 即使本机密钥删除失败也继续移除元数据，避免列表残留无法删除
        }
        const result = deleteCustomModelState(stateRef.current, modelId);
        updateState(() => result.state);
        showToast(result.wasCurrent ? '已删除模型并回退到 YAI 极速' : `已删除 ${meta.name}`);
      },
    });
  }

  async function exportAllData() {
    if (exporting) return;
    setExporting(true);
    try {
      const bundle = buildExportBundle(
        stateRef.current,
        authRef.current?.user ?? null,
        new Date().toISOString(),
        appearance,
      );
      const json = serializeExportBundle(bundle);
      const result = await shareTextExport(`yai-agent-export-${dateStamp()}.json`, json, 'application/json');
      showToast(result.mode === 'shared' ? '已生成导出包（不含明文 Key）' : '导出包已复制到剪贴板（不含明文 Key）');
    } catch {
      showToast('导出失败，请重试', 'warn');
    } finally {
      setExporting(false);
    }
  }

  function askDeleteAllData() {
    if (streamingRef.current) {
      showToast('正在生成中，先停止再删除数据', 'warn');
      return;
    }
    setConfirm({
      title: '删除全部本地数据？',
      message:
        '会清除本机的对话记录、模型配置、文档记录，以及 Keychain / Keystore 中的自有模型密钥与登录令牌，无法恢复；已登录账号会退出。',
      confirmText: '删除全部数据',
      danger: true,
      onConfirm: async () => {
        pendingAuthActionRef.current = null;
        const modelIds = stateRef.current.customModels.map((model) => model.id);
        for (const id of modelIds) {
          await deleteModelKey(id).catch(() => undefined);
        }
        if (authRef.current) {
          await client.logout().catch(() => undefined);
        }
        await clearAppState().catch(() => undefined);
        resetAppearance();
        authRef.current = null;
        setAuth(null);
        updateGuestSession(null);
        setSubscription(null);
        setAccountPage(null);
        setPersonalizationPage(null);
        setPersonalizationBack(null);
        setP1Feature(null);
        setPersonalizationSync({ status: 'idle', lastSyncedAt: null, error: null });
        setHistorySync(createHistorySyncState());
        historyCursorsRef.current = {};
        setHistoryCursors({});
        setOlderMessagesError(null);
        setShareHideAttachmentsState(false);
        const fresh = resetLocalState();
        updateState(() => fresh);
        setPersonalizationRevision((value) => value + 1);
        setSheet(null);
        setConfigTarget(null);
        setLogin(null);
        setSourceDetail(null);
        setArtifactPreview(null);
        setScreen('launch');
        showToast('已删除全部本地数据');
      },
    });
  }

  async function exportArtifactFile(artifact: Artifact, format: 'md' | 'pdf') {
    if (!authRef.current) throw new Error('请先登录后导出产物');
    const result = await client.exportArtifact(artifact.id, format);
    const shared = await shareBytesExport(result.fileName, result.bytes, result.contentType);
    return { fileName: shared.fileName, mode: shared.mode };
  }

  function purchasePro(productId: string) {
    if (!requireLogin('登录后升级 Pro，订阅权益与额度同步到账号', () => purchasePro(productId))) return;
    if (subscriptionBusy) return;
    setSubscriptionBusy(true);
    void (async () => {
      try {
        const request = await iapClient.purchase(productId);
        const result = await client.verifySubscription(request);
        setSubscription(result.entitlement);
        applyQuota(result.quota);
        if (result.entitlement.active) {
          showToast('Pro 已生效，内置额度已更新');
        } else {
          showToast(result.subscription.status === 'revoked' ? '订阅已撤销，未生效' : '购买已记录，但订阅当前未生效', 'warn');
        }
      } catch (error) {
        showToast(error instanceof Error ? error.message : '购买校验失败，请稍后重试', 'warn');
      } finally {
        setSubscriptionBusy(false);
      }
    })();
  }

  function restorePurchases() {
    if (!requireLogin('登录后恢复已购买的 Pro 订阅', () => restorePurchases())) return;
    if (subscriptionBusy) return;
    setSubscriptionBusy(true);
    void (async () => {
      try {
        const request = await iapClient.restore();
        if (!request) {
          showToast('没有找到可恢复的购买记录', 'warn');
          return;
        }
        const result = await client.restoreSubscription(request);
        setSubscription(result.entitlement);
        applyQuota(result.quota);
        if (result.entitlement.active) {
          showToast(`已恢复 Pro 订阅（校验 ${result.restored} 笔购买）`);
        } else {
          showToast('未找到有效的 Pro 订阅', 'warn');
        }
      } catch (error) {
        showToast(error instanceof Error ? error.message : '恢复购买失败，请稍后重试', 'warn');
      } finally {
        setSubscriptionBusy(false);
      }
    })();
  }

  function openSourceDetail(source: Source) {
    setSourceDetail(source);
  }
  function closeSourceDetail() {
    setSourceDetail(null);
  }
  function openArtifactPreview(artifact: Artifact) {
    setArtifactPreview(artifact);
  }
  function closeArtifactPreview() {
    setArtifactPreview(null);
  }

  return {
    hydrated,
    state,
    auth,
    guestSession,
    subscription,
    subscriptionBusy,
    iapMode: iapClient.mode,
    screen,
    accountPage,
    personalizationPage,
    p1Feature,
    personalizationSync,
    personalizationRevision,
    config,
    featureFlags: config?.flags ?? DEFAULT_FEATURE_FLAGS,
    personalizationLimits: config?.limits ?? PERSONALIZATION_LIMITS,
    historySync,
    historyCursors,
    olderMessagesLoading,
    olderMessagesError,
    sheet,
    shareHideAttachments,
    configTarget,
    login,
    confirm,
    confirmBusy,
    sourceDetail,
    artifactPreview,
    toast,
    streaming,
    uploading,
    exporting,
    sharing,
    apiBaseUrl: API_BASE_URL,
    navigate,
    openAccountPage,
    closeAccountPage,
    openPersonalization,
    closePersonalizationPage,
    openP1Feature,
    refreshConfig: () => void refreshConfig(),
    syncPersonalization: () => void syncPersonalization(),
    savePersona,
    createQuickCommand,
    updateQuickCommand,
    deleteQuickCommand,
    askDeleteQuickCommand,
    syncHistory: () => void syncHistory(),
    loadOlderMessages,
    fetchQuotaLedger,
    fetchShares,
    askRevokeShare,
    copyShareLink,
    shareCurrentConversation,
    shareMessage,
    setShareHideAttachments,
    confirmShare,
    openSheet,
    closeSheet,
    openConfig,
    closeConfig,
    openLogin,
    closeLogin,
    onLoginSuccess,
    requestLoginCode,
    verifyLoginCode,
    logout,
    showToast,
    closeConfirm,
    acceptConfirm,
    openSourceDetail,
    closeSourceDetail,
    openArtifactPreview,
    closeArtifactPreview,
    selectModel,
    selectAgent,
    askSelectP1,
    createNewSession,
    switchSession,
    askClearCurrentSession,
    exportConversation,
    toggleWebSearch,
    send,
    stop,
    regenerate,
    retry,
    handleErrorAction,
    copyMessage,
    exportMessage,
    pickAndUploadDocument,
    retryDocument,
    removeSessionDocument,
    loadDocumentDetail,
    saveCustomModel,
    deleteCustomModel,
    exportAllData,
    askDeleteAllData,
    exportArtifactFile,
    refreshSubscription: () => void refreshSubscription(),
    purchasePro,
    restorePurchases,
  };
}
