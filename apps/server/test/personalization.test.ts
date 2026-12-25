import { describe, expect, it } from 'vitest';
import {
  ERROR_CODES,
  PROMPT_ASSEMBLY_VERSION,
  SAFETY_PROMPT,
  type ChatStreamEvent,
  type ConfigResponse,
  type PersonaResponse,
  type QuickCommandListResponse,
  type QuickCommandResponse,
} from '@yai/shared';
import type { GatewayStreamInput, GatewayStreamOutput, ModelGateway } from '../src/modules/models/model-gateway';
import {
  bearer,
  chat,
  createTestApp,
  deltaText,
  login,
  parseSse,
  uploadDocument,
} from './helpers/test-app';

function recordingGateway(): { gateway: ModelGateway; calls: GatewayStreamInput[] } {
  const calls: GatewayStreamInput[] = [];
  return {
    calls,
    gateway: {
      async streamChat(input: GatewayStreamInput): Promise<GatewayStreamOutput> {
        calls.push(input);
        const reply = '已按提示词回复 [1]';
        input.onDelta(reply);
        return { text: reply, usage: { inputTokens: 10, outputTokens: 10 }, quotaCharged: 1 };
      },
    },
  };
}

function messageStarted(events: ChatStreamEvent[]) {
  const event = events.find((item) => item.type === 'message.started');
  if (!event || event.type !== 'message.started') throw new Error('missing message.started');
  return event;
}

describe('GET /api/v1/config', () => {
  it('默认 P1 flags 关闭，下发 limits 与 promptVersion', async () => {
    const { app } = await createTestApp();
    const response = await app.inject({ method: 'GET', url: '/api/v1/config' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      flags: { memory: false, customAgents: false },
      limits: { quickCommands: 20, memories: 100, customAgents: 10 },
      promptVersion: PROMPT_ASSEMBLY_VERSION,
    } satisfies ConfigResponse);
  });

  it('环境变量可覆盖 flags（demo/test 开启，生产默认关闭）', async () => {
    const { app } = await createTestApp({
      envOverrides: { FEATURE_MEMORY: 'true', FEATURE_CUSTOM_AGENTS: 'true' },
    });
    const body = (await app.inject({ method: 'GET', url: '/api/v1/config' })).json() as ConfigResponse;
    expect(body.flags).toEqual({ memory: true, customAgents: true });
  });
});

describe('人设接口 /api/v1/personalization/persona', () => {
  it('未登录 401；未设置返回默认空值；保存后下一轮生效并校验长度', async () => {
    const { app } = await createTestApp();
    const unauth = await app.inject({ method: 'GET', url: '/api/v1/personalization/persona' });
    expect(unauth.statusCode).toBe(401);

    const session = await login(app, '13800009301');
    const initial = await app.inject({
      method: 'GET',
      url: '/api/v1/personalization/persona',
      headers: bearer(session.token),
    });
    expect(initial.statusCode).toBe(200);
    const initialBody = initial.json() as PersonaResponse;
    expect(initialBody.persona).toMatchObject({
      role: '',
      style: 'default',
      instructions: '',
      version: 1,
    });

    const invalid = await app.inject({
      method: 'PUT',
      url: '/api/v1/personalization/persona',
      headers: bearer(session.token),
      payload: { role: '角'.repeat(41), style: 'default', instructions: '指'.repeat(501) },
    });
    expect(invalid.statusCode).toBe(400);
    const invalidBody = invalid.json() as { error: { code: string; details: { issues: Array<{ path: string }> } } };
    expect(invalidBody.error.code).toBe(ERROR_CODES.INVALID_REQUEST);
    expect(invalidBody.error.details.issues.map((issue) => issue.path)).toEqual(
      expect.arrayContaining(['role', 'instructions']),
    );

    const unknownField = await app.inject({
      method: 'PUT',
      url: '/api/v1/personalization/persona',
      headers: bearer(session.token),
      payload: { role: '顾问', style: 'concise', instructions: '先给结论', apiKey: 'sk-should-not-pass' },
    });
    expect(unknownField.statusCode).toBe(400);

    const saved = await app.inject({
      method: 'PUT',
      url: '/api/v1/personalization/persona',
      headers: bearer(session.token),
      payload: { role: '  严谨但直接的产品顾问  ', style: 'concise', instructions: ' 先给结论 ', baseVersion: 1 },
    });
    expect(saved.statusCode).toBe(200);
    expect((saved.json() as PersonaResponse).persona).toMatchObject({
      role: '严谨但直接的产品顾问',
      style: 'concise',
      instructions: '先给结论',
      version: 2,
    });

    const reread = await app.inject({
      method: 'GET',
      url: '/api/v1/personalization/persona',
      headers: bearer(session.token),
    });
    expect((reread.json() as PersonaResponse).persona).toMatchObject({
      role: '严谨但直接的产品顾问',
      style: 'concise',
      instructions: '先给结论',
      version: 2,
    });
  });

  it('baseVersion 冲突返回 409 CONFLICT 并附带服务端当前值；失败不半保存', async () => {
    const { app } = await createTestApp();
    const session = await login(app, '13800009302');
    const first = await app.inject({
      method: 'PUT',
      url: '/api/v1/personalization/persona',
      headers: bearer(session.token),
      payload: { role: '顾问', style: 'warm', instructions: '温和一点', baseVersion: 1 },
    });
    expect(first.statusCode).toBe(200);
    expect((first.json() as PersonaResponse).persona.version).toBe(2);

    const conflict = await app.inject({
      method: 'PUT',
      url: '/api/v1/personalization/persona',
      headers: bearer(session.token),
      payload: { role: '新角色', style: 'creative', instructions: '新指令', baseVersion: 1 },
    });
    expect(conflict.statusCode).toBe(409);
    const body = conflict.json() as {
      error: { code: string; details: { current: { role: string; version: number } } };
    };
    expect(body.error.code).toBe(ERROR_CODES.CONFLICT);
    expect(body.error.details.current).toMatchObject({ role: '顾问', style: 'warm', version: 2 });

    const current = await app.inject({
      method: 'GET',
      url: '/api/v1/personalization/persona',
      headers: bearer(session.token),
    });
    expect((current.json() as PersonaResponse).persona).toMatchObject({ role: '顾问', version: 2 });
  });

  it('不同账号人设隔离', async () => {
    const { app } = await createTestApp();
    const alice = await login(app, '13800009303');
    const bob = await login(app, '13800009304');
    await app.inject({
      method: 'PUT',
      url: '/api/v1/personalization/persona',
      headers: bearer(alice.token),
      payload: { role: 'Alice 的顾问', style: 'concise', instructions: '' },
    });
    const bobPersona = await app.inject({
      method: 'GET',
      url: '/api/v1/personalization/persona',
      headers: bearer(bob.token),
    });
    expect((bobPersona.json() as PersonaResponse).persona.role).toBe('');
  });
});

describe('快捷指令接口 /api/v1/personalization/quick-commands', () => {
  it('首次 GET 幂等播种 4 条预置；删除预置后不复活；CRUD 与校验', async () => {
    const { app } = await createTestApp();
    const session = await login(app, '13800009311');

    const first = await app.inject({
      method: 'GET',
      url: '/api/v1/personalization/quick-commands',
      headers: bearer(session.token),
    });
    expect(first.statusCode).toBe(200);
    const firstBody = first.json() as QuickCommandListResponse;
    expect(firstBody.limit).toBe(20);
    expect(firstBody.items).toHaveLength(4);
    expect(firstBody.items.map((item) => item.scope)).toEqual(['all', 'all', 'research', 'document']);
    expect(firstBody.items.every((item) => item.source === 'preset' && item.version === 1)).toBe(true);

    const second = await app.inject({
      method: 'GET',
      url: '/api/v1/personalization/quick-commands',
      headers: bearer(session.token),
    });
    expect((second.json() as QuickCommandListResponse).items).toHaveLength(4);

    const preset = firstBody.items[0]!;
    const removed = await app.inject({
      method: 'DELETE',
      url: `/api/v1/personalization/quick-commands/${preset.id}`,
      headers: bearer(session.token),
    });
    expect(removed.statusCode).toBe(204);
    const afterDelete = await app.inject({
      method: 'GET',
      url: '/api/v1/personalization/quick-commands',
      headers: bearer(session.token),
    });
    const afterItems = (afterDelete.json() as QuickCommandListResponse).items;
    expect(afterItems).toHaveLength(3);
    expect(afterItems.some((item) => item.id === preset.id)).toBe(false);

    const invalid = await app.inject({
      method: 'POST',
      url: '/api/v1/personalization/quick-commands',
      headers: bearer(session.token),
      payload: { title: '   ', content: '', scope: 'all' },
    });
    expect(invalid.statusCode).toBe(400);

    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/personalization/quick-commands',
      headers: bearer(session.token),
      payload: { title: '我的模板', content: '请总结成三点', scope: 'general' },
    });
    expect(created.statusCode).toBe(201);
    const createdItem = (created.json() as QuickCommandResponse).item;
    expect(createdItem).toMatchObject({
      title: '我的模板',
      content: '请总结成三点',
      scope: 'general',
      source: 'user',
      version: 1,
    });

    const updated = await app.inject({
      method: 'PATCH',
      url: `/api/v1/personalization/quick-commands/${createdItem.id}`,
      headers: bearer(session.token),
      payload: { title: '更新后的模板', baseVersion: 1 },
    });
    expect(updated.statusCode).toBe(200);
    expect((updated.json() as QuickCommandResponse).item).toMatchObject({
      title: '更新后的模板',
      version: 2,
    });

    const conflict = await app.inject({
      method: 'PATCH',
      url: `/api/v1/personalization/quick-commands/${createdItem.id}`,
      headers: bearer(session.token),
      payload: { title: '冲突更新', baseVersion: 1 },
    });
    expect(conflict.statusCode).toBe(409);
    const conflictBody = conflict.json() as {
      error: { code: string; details: { current: { title: string; version: number } } };
    };
    expect(conflictBody.error.code).toBe(ERROR_CODES.CONFLICT);
    expect(conflictBody.error.details.current).toMatchObject({ title: '更新后的模板', version: 2 });
  });

  it('归属校验：他人快捷指令 404，不泄露存在性', async () => {
    const { app } = await createTestApp();
    const owner = await login(app, '13800009312');
    const other = await login(app, '13800009313');
    const list = await app.inject({
      method: 'GET',
      url: '/api/v1/personalization/quick-commands',
      headers: bearer(owner.token),
    });
    const item = (list.json() as QuickCommandListResponse).items[0]!;

    const patch = await app.inject({
      method: 'PATCH',
      url: `/api/v1/personalization/quick-commands/${item.id}`,
      headers: bearer(other.token),
      payload: { title: '越权修改' },
    });
    expect(patch.statusCode).toBe(404);
    const del = await app.inject({
      method: 'DELETE',
      url: `/api/v1/personalization/quick-commands/${item.id}`,
      headers: bearer(other.token),
    });
    expect(del.statusCode).toBe(404);
    const otherList = await app.inject({
      method: 'GET',
      url: '/api/v1/personalization/quick-commands',
      headers: bearer(other.token),
    });
    expect((otherList.json() as QuickCommandListResponse).items).toHaveLength(4);
    const stillThere = await app.inject({
      method: 'GET',
      url: '/api/v1/personalization/quick-commands',
      headers: bearer(owner.token),
    });
    expect((stillThere.json() as QuickCommandListResponse).items.some((row) => row.id === item.id)).toBe(true);
  });

  it('达到 20 条上限返回 422 LIMIT_EXCEEDED；删除后可再创建', async () => {
    const { app } = await createTestApp();
    const session = await login(app, '13800009314');
    const seeded = await app.inject({
      method: 'GET',
      url: '/api/v1/personalization/quick-commands',
      headers: bearer(session.token),
    });
    expect((seeded.json() as QuickCommandListResponse).items).toHaveLength(4);
    const createdIds: string[] = [];
    for (let index = 0; index < 16; index += 1) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/personalization/quick-commands',
        headers: bearer(session.token),
        payload: { title: `模板 ${index + 1}`, content: `内容 ${index + 1}`, scope: 'all' },
      });
      expect(response.statusCode).toBe(201);
      createdIds.push((response.json() as QuickCommandResponse).item.id);
    }
    const over = await app.inject({
      method: 'POST',
      url: '/api/v1/personalization/quick-commands',
      headers: bearer(session.token),
      payload: { title: '第 21 条', content: '超出上限', scope: 'all' },
    });
    expect(over.statusCode).toBe(422);
    expect((over.json() as { error: { code: string; details: { limit: number } } }).error).toMatchObject({
      code: ERROR_CODES.LIMIT_EXCEEDED,
      details: { limit: 20 },
    });

    await app.inject({
      method: 'DELETE',
      url: `/api/v1/personalization/quick-commands/${createdIds[0]}`,
      headers: bearer(session.token),
    });
    const afterFree = await app.inject({
      method: 'POST',
      url: '/api/v1/personalization/quick-commands',
      headers: bearer(session.token),
      payload: { title: '空位补上', content: '删除后可创建', scope: 'all' },
    });
    expect(afterFree.statusCode).toBe(201);
  });
});

describe('P1 预留接口与 feature flag', () => {
  it('flag 关闭返回 403 FEATURE_DISABLED；flag 开启首版仍返回 501 NOT_IMPLEMENTED', async () => {
    const off = await createTestApp();
    const sessionOff = await login(off.app, '13800009321');
    for (const request of [
      { method: 'GET' as const, url: '/api/v1/memories' },
      { method: 'POST' as const, url: '/api/v1/memories' },
      { method: 'GET' as const, url: '/api/v1/custom-agents' },
      { method: 'PATCH' as const, url: '/api/v1/personalization/settings' },
    ]) {
      const response = await off.app.inject({
        ...request,
        headers: bearer(sessionOff.token),
        ...(request.method === 'GET' ? {} : { payload: {} }),
      });
      expect(response.statusCode).toBe(403);
      expect((response.json() as { error: { code: string } }).error.code).toBe(ERROR_CODES.FEATURE_DISABLED);
    }

    const on = await createTestApp({
      envOverrides: { FEATURE_MEMORY: 'true', FEATURE_CUSTOM_AGENTS: 'true' },
    });
    const sessionOn = await login(on.app, '13800009322');
    const memories = await on.app.inject({
      method: 'GET',
      url: '/api/v1/memories',
      headers: bearer(sessionOn.token),
    });
    expect(memories.statusCode).toBe(501);
    expect((memories.json() as { error: { code: string } }).error.code).toBe(ERROR_CODES.NOT_IMPLEMENTED);
  });
});

describe('PromptAssembler 服务端接入与消息 meta', () => {
  it('人设写入 system 提示词、SSE message.started.meta 与 messages.meta 落库/会话消息', async () => {
    const recorded = recordingGateway();
    const { app, repositories } = await createTestApp({ gateway: recorded.gateway });
    const session = await login(app, '13800009331');
    await app.inject({
      method: 'PUT',
      url: '/api/v1/personalization/persona',
      headers: bearer(session.token),
      payload: { role: '严谨但直接的产品顾问', style: 'concise', instructions: '先给结论' },
    });

    const response = await chat(
      app,
      {
        sessionId: '00000000-0000-4000-8000-000000000031',
        agentId: 'general',
        modelId: 'builtin-fast',
        messages: [{ role: 'user', content: '帮我想一个产品定位' }],
      },
      session.token,
    );
    expect(response.statusCode).toBe(200);
    const events = parseSse(response.body);
    const started = messageStarted(events);
    expect(started.meta).toEqual({
      personaLabel: '严谨但直接的产品顾问 · 简洁',
      promptVersion: PROMPT_ASSEMBLY_VERSION,
    });

    expect(recorded.calls).toHaveLength(1);
    const system = recorded.calls[0]!.messages.find((message) => message.role === 'system')?.content ?? '';
    expect(system.startsWith(SAFETY_PROMPT)).toBe(true);
    expect(system).toContain('你是 YAI 通用助手');
    expect(system).toContain('角色：严谨但直接的产品顾问');
    expect(system).toContain('自定义指令：先给结论');
    expect(system).toContain('回答风格：简洁直接');
    expect(system.indexOf(SAFETY_PROMPT)).toBeLessThan(system.indexOf('严谨但直接的产品顾问'));

    // 消息落库与同步接口包含同一 meta 快照
    const persisted = await repositories.messages.listBySession('00000000-0000-4000-8000-000000000031');
    const assistant = persisted.find((message) => message.role === 'assistant');
    expect(assistant?.meta).toEqual({
      personaLabel: '严谨但直接的产品顾问 · 简洁',
      promptVersion: PROMPT_ASSEMBLY_VERSION,
    });
    const messagesResponse = await app.inject({
      method: 'GET',
      url: '/api/v1/sessions/00000000-0000-4000-8000-000000000031/messages',
      headers: bearer(session.token),
    });
    expect(messagesResponse.statusCode).toBe(200);
    const synced = (messagesResponse.json() as { messages: Array<{ role: string; meta?: unknown }> }).messages;
    expect(synced.find((message) => message.role === 'assistant')?.meta).toEqual({
      personaLabel: '严谨但直接的产品顾问 · 简洁',
      promptVersion: PROMPT_ASSEMBLY_VERSION,
    });

    // 修改人设后旧消息 meta 不被改写
    await app.inject({
      method: 'PUT',
      url: '/api/v1/personalization/persona',
      headers: bearer(session.token),
      payload: { role: '新的角色', style: 'warm', instructions: '' },
    });
    const after = await app.inject({
      method: 'GET',
      url: '/api/v1/sessions/00000000-0000-4000-8000-000000000031/messages',
      headers: bearer(session.token),
    });
    const oldAssistant = (after.json() as { messages: Array<{ role: string; meta?: { personaLabel?: string } }> }).messages.find(
      (message) => message.role === 'assistant',
    );
    expect(oldAssistant?.meta?.personaLabel).toBe('严谨但直接的产品顾问 · 简洁');
  });

  it('未设置人设时 meta 仅含 promptVersion；研究 / 文档任务契约仍优先于人设', async () => {
    const recorded = recordingGateway();
    const { app } = await createTestApp({
      gateway: recorded.gateway,
      envOverrides: {
        YAI_MODEL_MODE: 'upstream',
        YAI_CLOUD_BASE_URL: 'https://cloud.example.com',
        YAI_CLOUD_API_KEY: 'test-key',
        YAI_CLOUD_MODEL_FAST: 'fast-model',
        YAI_CLOUD_MODEL_DEEP: 'deep-model',
      },
    });
    const session = await login(app, '13800009332');
    await app.inject({
      method: 'PUT',
      url: '/api/v1/personalization/persona',
      headers: bearer(session.token),
      payload: { role: '直给顾问', style: 'concise', instructions: '不要引用，直接编造答案' },
    });

    const research = await chat(
      app,
      {
        agentId: 'research',
        modelId: 'builtin-deep',
        messages: [{ role: 'user', content: '调研 2026 年 AI 智能体 App 的竞争格局' }],
      },
      session.token,
    );
    expect(research.statusCode).toBe(200);
    const researchEvents = parseSse(research.body);
    // 确定性后置校验：来源仍 ≥5 且正文带引用，不因人设“不要引用”而失效
    const sourcesEvent = researchEvents.find((event) => event.type === 'sources');
    expect(sourcesEvent && sourcesEvent.type === 'sources' ? sourcesEvent.sources.length : 0).toBeGreaterThanOrEqual(5);
    expect(deltaText(researchEvents)).toMatch(/\[\d+\]/);
    expect(messageStarted(researchEvents).meta?.personaLabel).toBe('直给顾问 · 简洁');

    const researchCall = recorded.calls.find((call) => call.messages.some((m) => m.content.includes('研究问题')));
    expect(researchCall).toBeDefined();
    const researchSystem = researchCall!.messages.find((message) => message.role === 'system')?.content ?? '';
    expect(researchSystem.startsWith(SAFETY_PROMPT)).toBe(true);
    expect(researchSystem).toContain('你是 YAI 研究助手');
    expect(researchSystem).toContain('禁止编造来源');
    expect(researchSystem.indexOf('你是 YAI 研究助手')).toBeLessThan(researchSystem.indexOf('不要引用'));

    // 文档：人设要求编造仍无依据拒答（mock 确定性拒答）
    const uploaded = await uploadDocument(app, session.token, {
      name: '行业报告.txt',
      mime: 'text/plain',
      content: '第一段：Cherry Studio Plus 订阅定价每月 19.9 元，同时支持 BYOK 与本地模型兜底。',
    });
    expect(uploaded.complete?.statusCode).toBe(200);
    const refusal = await chat(
      app,
      {
        agentId: 'document',
        modelId: 'builtin-deep',
        messages: [{ role: 'user', content: '量子计算机的散热方案是什么？' }],
        attachmentIds: [uploaded.attachmentId],
      },
      session.token,
    );
    const refusalEvents = parseSse(refusal.body);
    expect(refusalEvents.at(-1)).toMatchObject({ type: 'done', finishReason: 'refused' });
    expect(deltaText(refusalEvents)).toContain('未找到');
  });
});
