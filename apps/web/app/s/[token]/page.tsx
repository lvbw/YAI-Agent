import type { Metadata } from 'next';
import type { ShareSnapshot } from '@yai/shared';

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

function apiBase(): string {
  return (process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:8787').replace(/\/+$/, '');
}

async function loadShare(token: string): Promise<{ share?: ShareSnapshot; error?: string }> {
  try {
    const response = await fetch(`${apiBase()}/api/v1/shares/${encodeURIComponent(token)}`, {
      cache: 'no-store',
    });
    if (response.ok) return { share: (await response.json()) as ShareSnapshot };
    if (response.status === 410) return { error: '该分享链接已失效或已撤销' };
    if (response.status === 404) return { error: '分享链接不存在或已删除' };
    return { error: '分享内容暂时无法加载，请稍后重试' };
  } catch {
    return { error: '分享服务暂时不可用，请稍后重试' };
  }
}

export default async function SharePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { share, error } = await loadShare(token);

  if (error || !share) {
    return (
      <main className="shell">
        <div className="card">
          <span className="badge">只读分享</span>
          <h1>{error ?? '分享内容不可用'}</h1>
          <p className="muted">如需继续使用，请返回 YAI-Agent App 重新生成分享链接。</p>
        </div>
      </main>
    );
  }

  const sources = share.hideAttachments
    ? (share.sources ?? []).filter(
        (source) => !source.attachmentId && !source.page && !source.paragraph && !source.quote,
      )
    : share.sources ?? [];

  return (
    <main className="shell">
      <header className="header">
        <span className="badge">YAI-Agent · 只读分享</span>
        <h1>{share.title}</h1>
        <p className="muted">
          创建于 {new Date(share.createdAt).toLocaleString('zh-CN')} · 不可编辑、不可继续对话
        </p>
        {share.hideAttachments ? (
          <p className="muted">分享者已隐藏附件与文档引用，仅展示对话正文、模型名称与公网来源。</p>
        ) : null}
      </header>

      <section className="card">
        {share.messages.map((message, index) => (
          <article key={`${message.role}-${index}`} className={`message message-${message.role}`}>
            <div className="message-meta">
              <strong>{message.role === 'user' ? '用户' : 'YAI-Agent'}</strong>
              {message.modelName ? <span className="pill">{message.modelName}</span> : null}
            </div>
            <div className="message-text">{message.text}</div>
          </article>
        ))}
      </section>

      {sources.length > 0 ? (
        <section className="card">
          <h2>来源</h2>
          <ol className="sources">
            {sources.map((source) => (
              <li key={source.id}>
                {source.url ? (
                  <a href={source.url} target="_blank" rel="noreferrer noopener">
                    {source.title}
                  </a>
                ) : (
                  <span>{source.title}</span>
                )}
                {source.domain ? <span className="muted"> · {source.domain}</span> : null}
                {source.page ? <span className="muted"> · p.{source.page}</span> : null}
                {source.note ? <div className="muted">{source.note}</div> : null}
                {source.quote ? <blockquote>{source.quote}</blockquote> : null}
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      {share.artifact ? (
        <section className="card">
          <h2>产物</h2>
          <p>
            <strong>{share.artifact.title}</strong>
            <span className="pill">{share.artifact.format.toUpperCase()}</span>
          </p>
          <p className="muted">
            {share.artifact.fileName}
            {share.artifact.meta ? ` · ${share.artifact.meta}` : ''}
          </p>
          {share.artifact.downloadUrl ? (
            <p>
              <a href={share.artifact.downloadUrl} target="_blank" rel="noreferrer noopener">
                下载产物
              </a>
            </p>
          ) : null}
          {share.artifact.content ? <pre className="artifact">{share.artifact.content}</pre> : null}
        </section>
      ) : null}

      <footer className="footer muted">YAI-Agent · 只读分享页</footer>
    </main>
  );
}
