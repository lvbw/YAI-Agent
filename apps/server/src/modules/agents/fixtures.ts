import type { Artifact, Source, TaskStep } from '@yai/shared';

/**
 * 脚手架 Mock 数据：仅用于在 YAI_MODEL_MODE=mock 时演示研究 / 文档助手的
 * 事件协议（步骤 → 来源 → 产物 → 流式正文 → 用量）。
 * 真实实现必须由检索 / 文件索引管线产出，禁止直接复用这些静态内容上线。
 */

export const RESEARCH_SOURCES: Source[] = [
  {
    id: 's1',
    title: 'QuestMobile：2026 年三季度 AI 应用市场报告',
    domain: 'questmobile.com.cn',
    note: '5.46 亿 MAU / 豆包 4.19 亿',
    url: 'https://www.questmobile.com.cn/research/report/2112396781593624578/',
  },
  {
    id: 's2',
    title: 'Kimi 会员订阅服务权益介绍',
    domain: 'kimi.com',
    note: '五档会员共享额度池',
    url: 'https://www.kimi.com/help/membership/membership-overview',
  },
  {
    id: 's3',
    title: 'Cherry Studio 订阅方案',
    domain: 'cherryai.com.cn',
    note: 'Plus ¥19.9 + BYOK 兜底',
    url: 'https://cherryai.com.cn/subscription',
  },
  {
    id: 's4',
    title: 'Chatbox AI 定价',
    domain: 'chatboxai.app',
    note: 'Lite $3.99 / Pro $19.99',
    url: 'https://chatboxai.app/pricing',
  },
  {
    id: 's5',
    title: '豆包付费服务协议',
    domain: 'doubao.com',
    note: '三档专业版额度',
    url: 'https://www.doubao.com/legal/ey01',
  },
  {
    id: 's6',
    title: 'Manus 定价',
    domain: 'manus.im',
    note: 'Pro $20 含 4000 credits',
    url: 'https://manus.im/pricing',
  },
];

export function buildResearchSteps(topic: string): TaskStep[] {
  return [
    { id: 'plan', title: `拆解问题：${topic}`, status: 'done' },
    { id: 'search', title: '检索 6 个来源（官网、定价页、行业报告）', status: 'done' },
    { id: 'verify', title: '交叉核对 3 个关键数据', status: 'done' },
    { id: 'write', title: '生成 1 页简报', status: 'done' },
  ];
}

export function buildResearchReport(topic: string): string {
  return [
    `我按「${topic}」检索了 6 个来源，先把结论放前面：`,
    '',
    '2026 年的竞争焦点已经从「模型数量」转向「任务交付 + 额度计费」：',
    '- 混合形态成为标配：Cherry / Chatbox / LobeHub 都同时提供内置订阅、BYOK 与本地模型 [3][4]。',
    '- 计费从会员转向额度池：Kimi 共享 token 额度，Chatbox 用计算点，Manus 用 credits [2][4][6]。',
    '- 移动端仍是缺口：专业工具的强项在桌面，机会在「手机发起、桌面接管、结果可交付」[1]。',
    '',
    '我把 6 个来源和 3 个关键判断整理成了一页简报，你可以直接导出。',
  ].join('\n');
}

export const RESEARCH_ARTIFACT: Omit<Artifact, 'content'> = {
  id: 'artifact-research-mock',
  title: 'AI 智能体市场简报',
  format: 'md',
  fileName: 'AI智能体市场简报.md',
  meta: '1 页 · 6 个来源 · 3 个关键判断',
};

export const DOCUMENT_STEPS: TaskStep[] = [
  { id: 'read', title: '读取 32 页报告', status: 'done' },
  { id: 'locate', title: '定位相关段落', status: 'done' },
  { id: 'verify', title: '核对页码与原文', status: 'done' },
];

export const DOCUMENT_SOURCES: Source[] = [
  { id: 'doc-p8', title: '竞争焦点：从回答到交付', page: 8, quote: '聊天框正在变成任务控制台。' },
  { id: 'doc-p12', title: '移动端用户规模', page: 12, quote: '2026 年 9 月 AI 原生 App 月活 5.46 亿。' },
  { id: 'doc-p18', title: '从会员到额度池', page: 18, quote: '固定席位难以覆盖 Agent 任务的波动成本。' },
];

export const DOCUMENT_SUMMARY = [
  '根据这份报告，2026 年 AI 助手市场有三个核心结论：',
  '',
  '1. 竞争焦点正从「模型能力」转向「任务交付」——报告把研究、文档、PPT、网站列为 Agent 的主要交付物（p.8）。',
  '2. 移动端流量继续集中：2026 年 9 月中国 AI 原生 App 月活 5.46 亿，豆包 4.19 亿（p.12）。',
  '3. 付费模式从单一会员转向「额度池 + BYOK 兜底」：Kimi、Chatbox、Cherry 都在用额度/点数承接 Agent 成本（p.18）。',
].join('\n');

export const DOCUMENT_REFUSAL = [
  '资料中未找到「营收」相关数据。',
  '',
  '这份报告只覆盖用户规模、功能与定价，不包含厂商营收。建议补充财报、行业访谈或第三方测算后再判断；我不会用常识替你补这个数。',
].join('\n');
