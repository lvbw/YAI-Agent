export default function HomePage() {
  return (
    <main className="shell">
      <div className="card">
        <span className="badge">YAI-Agent · Web</span>
        <h1>只读分享页</h1>
        <p className="muted">
          Web 端在 MVP 中只承接对话 / 研究报告的只读分享，不提供编辑与继续对话。分享链接形如
          <code> /s/&lt;token&gt;</code>。
        </p>
        <p className="muted">
          移动端 App 是首版主路径：内置模型零配置对话、自有模型直连（密钥仅保存在本机）、研究 / 文档任务交付。
        </p>
      </div>
    </main>
  );
}
