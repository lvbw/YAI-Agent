import { describe, expect, it } from 'vitest';
import { GuestService } from '../src/modules/guest/guest.service';
import { createInMemoryRepositories } from './helpers/in-memory-repositories';
import { bearer, chat, createTestApp, login, parseSse } from './helpers/test-app';

describe('guest experience (1 builtin general chat)', () => {
  it('issues a guest session, allows one general chat without account assets, then requires login', async () => {
    const { app, repositories } = await createTestApp();

    const issued = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
    expect(issued.statusCode).toBe(200);
    const guest = issued.json() as { guestToken: string; tokenType: string; remainingChats: number };
    expect(guest.guestToken.startsWith('gst_')).toBe(true);
    expect(guest.tokenType).toBe('Guest');
    expect(guest.remainingChats).toBe(1);

    const payload = {
      agentId: 'general',
      modelId: 'builtin-fast',
      messages: [{ role: 'user', content: '你好，先体验一下' }],
    };
    const first = await chat(app, payload, guest.guestToken);
    expect(first.statusCode).toBe(200);
    const events = parseSse(first.body);
    expect(events.map((event) => event.type)).toContain('delta');
    expect(events.find((event) => event.type === 'usage')).toMatchObject({
      usage: { quotaCharged: 0 },
    });
    expect(events.find((event) => event.type === 'usage')).not.toHaveProperty('usage.quotaRemaining');
    expect(events.at(-1)).toMatchObject({ type: 'done', finishReason: 'stop' });

    // 游客不创建会话 / 消息（不建账号资产）
    const started = events.find((event) => event.type === 'message.started');
    const guestSessionId = started && started.type === 'message.started' ? started.sessionId : '';
    expect(await repositories.sessions.findById(guestSessionId)).toBeNull();
    expect(await repositories.messages.listBySession(guestSessionId)).toEqual([]);

    const second = await chat(app, payload, guest.guestToken);
    expect(second.statusCode).toBe(401);
    expect(second.json().error.code).toBe('GUEST_CHAT_EXHAUSTED');
    expect(second.json().error.details).toMatchObject({ remainingChats: 0 });

    // 游客令牌不能访问登录接口
    const quota = await app.inject({ method: 'GET', url: '/api/v1/quota', headers: bearer(guest.guestToken) });
    expect(quota.statusCode).toBe(401);
    await app.close();
  });

  it('rejects research/document, attachments and regenerate for guests without consuming the trial', async () => {
    const { app } = await createTestApp();
    const guest = (await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} })).json() as {
      guestToken: string;
    };

    const research = await chat(
      app,
      {
        agentId: 'research',
        modelId: 'builtin-deep',
        messages: [{ role: 'user', content: '调研一下' }],
      },
      guest.guestToken,
    );
    expect(research.statusCode).toBe(401);
    expect(research.json().error).toMatchObject({
      code: 'UNAUTHORIZED',
      details: { reason: 'login_required' },
    });

    const withAttachment = await chat(
      app,
      {
        agentId: 'general',
        modelId: 'builtin-fast',
        messages: [{ role: 'user', content: '看下文件' }],
        attachmentIds: ['att_1'],
      },
      guest.guestToken,
    );
    expect(withAttachment.statusCode).toBe(401);

    const regenerate = await chat(
      app,
      {
        agentId: 'general',
        modelId: 'builtin-fast',
        messages: [{ role: 'user', content: '重新生成' }],
        regenerateOf: 'msg_1',
      },
      guest.guestToken,
    );
    expect(regenerate.statusCode).toBe(401);

    // 被拒绝的请求不消耗唯一一次体验
    const allowed = await chat(
      app,
      {
        agentId: 'general',
        modelId: 'builtin-fast',
        messages: [{ role: 'user', content: '正式体验' }],
      },
      guest.guestToken,
    );
    expect(allowed.statusCode).toBe(200);
    await app.close();
  });

  it('rejects malformed / unknown guest tokens and extra fields without consuming', async () => {
    const { app } = await createTestApp();
    const invalid = await chat(
      app,
      { agentId: 'general', modelId: 'builtin-fast', messages: [{ role: 'user', content: 'hi' }] },
      'gst_not-a-real-token',
    );
    expect(invalid.statusCode).toBe(401);
    expect(invalid.json().error.code).toBe('UNAUTHORIZED');

    const guest = (await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} })).json() as {
      guestToken: string;
    };
    const extra = await chat(
      app,
      {
        agentId: 'general',
        modelId: 'builtin-fast',
        messages: [{ role: 'user', content: 'hi' }],
        apiKey: 'sk-should-be-rejected',
      },
      guest.guestToken,
    );
    expect(extra.statusCode).toBe(400);
    expect(extra.json().error.code).toBe('INVALID_REQUEST');

    const stillAvailable = await chat(
      app,
      { agentId: 'general', modelId: 'builtin-fast', messages: [{ role: 'user', content: 'hi' }] },
      guest.guestToken,
    );
    expect(stillAvailable.statusCode).toBe(200);
    await app.close();
  });

  it('expires guest sessions and rate limits issuance per IP', async () => {
    let current = new Date('2026-12-25T08:00:00.000Z');
    const repositories = createInMemoryRepositories();
    const guest = new GuestService({
      repository: repositories.guest,
      sessionTtlSeconds: 60,
      maxPerIpPerHour: 1,
      now: () => current,
    });
    const issued = await guest.issue({ ip: '10.0.0.1' });
    expect((await guest.authenticate(issued.guestToken))?.remainingChats).toBe(1);
    await expect(guest.issue({ ip: '10.0.0.1' })).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      statusCode: 429,
    });
    await guest.consumeChat(issued.guestToken);
    await expect(guest.consumeChat(issued.guestToken)).rejects.toMatchObject({
      code: 'GUEST_CHAT_EXHAUSTED',
    });
    current = new Date(current.getTime() + 61_000);
    expect(await guest.authenticate(issued.guestToken)).toBeNull();
  });
});

describe('account cloud sync: sessions, messages and share list', () => {
  it('creates, lists, updates, deletes sessions and enforces ownership', async () => {
    const { app } = await createTestApp();
    const owner = await login(app, '13800006001');
    const other = await login(app, '13800006002');

    const anonymous = await app.inject({ method: 'GET', url: '/api/v1/sessions' });
    expect(anonymous.statusCode).toBe(401);

    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: bearer(owner.token),
      payload: { id: 'session_cloud_1', agentId: 'general', title: '云端会话' },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().session).toMatchObject({
      id: 'session_cloud_1',
      agentId: 'general',
      title: '云端会话',
    });

    // 同 id 幂等；智能体不一致 400
    const repeated = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: bearer(owner.token),
      payload: { id: 'session_cloud_1', agentId: 'general' },
    });
    expect(repeated.statusCode).toBe(201);
    expect(repeated.json().session.title).toBe('云端会话');
    const agentConflict = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: bearer(owner.token),
      payload: { id: 'session_cloud_1', agentId: 'research' },
    });
    expect(agentConflict.statusCode).toBe(400);

    // 其他用户不能复用同 id，也不能读写 / 删除 / 拉消息
    const hijack = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: bearer(other.token),
      payload: { id: 'session_cloud_1', agentId: 'general' },
    });
    expect(hijack.statusCode).toBe(404);
    for (const request of [
      { method: 'GET' as const, url: '/api/v1/sessions/session_cloud_1' },
      { method: 'PATCH' as const, url: '/api/v1/sessions/session_cloud_1', payload: { title: 'hack' } },
      { method: 'DELETE' as const, url: '/api/v1/sessions/session_cloud_1' },
      { method: 'GET' as const, url: '/api/v1/sessions/session_cloud_1/messages' },
    ]) {
      const response = await app.inject({ ...request, headers: bearer(other.token) });
      expect(response.statusCode).toBe(404);
    }

    // 对话写入消息后可拉取并按 limit 截断
    const streamed = await chat(
      app,
      {
        sessionId: 'session_cloud_1',
        agentId: 'general',
        modelId: 'builtin-fast',
        messages: [{ role: 'user', content: '记录到云端' }],
      },
      owner.token,
    );
    expect(streamed.statusCode).toBe(200);

    const messages = await app.inject({
      method: 'GET',
      url: '/api/v1/sessions/session_cloud_1/messages',
      headers: bearer(owner.token),
    });
    expect(messages.statusCode).toBe(200);
    expect(messages.json().messages.map((message: { role: string }) => message.role)).toEqual([
      'user',
      'assistant',
    ]);
    expect(messages.json().messages[1]).toMatchObject({
      modelLabel: 'YAI 极速',
      finishReason: 'stop',
      usage: { quotaCharged: 2 },
    });
    const limited = await app.inject({
      method: 'GET',
      url: '/api/v1/sessions/session_cloud_1/messages?limit=1',
      headers: bearer(owner.token),
    });
    expect(limited.json().messages).toHaveLength(1);
    expect(limited.json().messages[0].role).toBe('assistant');

    // 列表按智能体过滤
    const listed = await app.inject({
      method: 'GET',
      url: '/api/v1/sessions?agentId=general',
      headers: bearer(owner.token),
    });
    expect(listed.statusCode).toBe(200);
    expect(listed.json().sessions).toHaveLength(1);
    const researchList = await app.inject({
      method: 'GET',
      url: '/api/v1/sessions?agentId=research',
      headers: bearer(owner.token),
    });
    expect(researchList.json().sessions).toHaveLength(0);
    const badQuery = await app.inject({
      method: 'GET',
      url: '/api/v1/sessions?unknown=1',
      headers: bearer(owner.token),
    });
    expect(badQuery.statusCode).toBe(400);

    // 更新标题
    const patched = await app.inject({
      method: 'PATCH',
      url: '/api/v1/sessions/session_cloud_1',
      headers: bearer(owner.token),
      payload: { title: '新标题' },
    });
    expect(patched.statusCode).toBe(200);
    expect(patched.json().session.title).toBe('新标题');
    const badPatch = await app.inject({
      method: 'PATCH',
      url: '/api/v1/sessions/session_cloud_1',
      headers: bearer(owner.token),
      payload: { title: '新标题', extra: true },
    });
    expect(badPatch.statusCode).toBe(400);

    // 删除后 404，消息随会话级联删除
    const deleted = await app.inject({
      method: 'DELETE',
      url: '/api/v1/sessions/session_cloud_1',
      headers: bearer(owner.token),
    });
    expect(deleted.statusCode).toBe(204);
    const afterDelete = await app.inject({
      method: 'GET',
      url: '/api/v1/sessions/session_cloud_1',
      headers: bearer(owner.token),
    });
    expect(afterDelete.statusCode).toBe(404);
    await app.close();
  });

  it('lists my shares with statuses and only for the owner', async () => {
    const { app } = await createTestApp();
    const owner = await login(app, '13800006011');
    const other = await login(app, '13800006012');

    const create = async (title: string) =>
      app.inject({
        method: 'POST',
        url: '/api/v1/shares',
        headers: bearer(owner.token),
        payload: { title, messages: [{ role: 'user', text: 'hello' }] },
      });
    const first = (await create('保留的分享')).json() as { token: string; url: string };
    const second = (await create('撤销的分享')).json() as { token: string; url: string };
    const revoke = await app.inject({
      method: 'DELETE',
      url: `/api/v1/shares/${second.token}`,
      headers: bearer(owner.token),
    });
    expect(revoke.statusCode).toBe(204);

    const anonymous = await app.inject({ method: 'GET', url: '/api/v1/shares' });
    expect(anonymous.statusCode).toBe(401);
    const otherList = await app.inject({
      method: 'GET',
      url: '/api/v1/shares',
      headers: bearer(other.token),
    });
    expect(otherList.statusCode).toBe(200);
    expect(otherList.json().shares).toEqual([]);

    const listed = await app.inject({
      method: 'GET',
      url: '/api/v1/shares',
      headers: bearer(owner.token),
    });
    expect(listed.statusCode).toBe(200);
    const shares = listed.json().shares as Array<{
      token: string;
      url: string;
      title: string;
      status: string;
      revokedAt: string | null;
    }>;
    expect(shares).toHaveLength(2);
    const active = shares.find((item) => item.token === first.token);
    const revoked = shares.find((item) => item.token === second.token);
    expect(active).toMatchObject({ title: '保留的分享', status: 'active', revokedAt: null });
    expect(active?.url).toContain(`/s/${first.token}`);
    expect(revoked).toMatchObject({ title: '撤销的分享', status: 'revoked' });
    expect(revoked?.revokedAt).not.toBeNull();
    await app.close();
  });
});
