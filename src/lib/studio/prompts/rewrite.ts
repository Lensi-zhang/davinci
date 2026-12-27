import type { ChatMessage } from '../../types'

export const REWRITE_PROMPT_VERSION = 'rewrite-v1'

/**
 * 片段重写提示词：只重写定位到的那一小段，其余正文由代码拼接，模型不整节重写。
 * 约束写死在提示词里：保持文风、篇幅与情节事实不变，只解决本条问题。
 */
export function buildRewriteMessages(input: {
  systemPrompt: string
  workTitle: string
  category: string
  synopsis: string
  styleHint: string
  chapterIndex: number
  chapterTitle: string
  quote: string
  prefix: string
  suffix: string
  reason: string
  suggestion: string
  ruleSummary: string
}): ChatMessage[] {
  const {
    systemPrompt,
    workTitle,
    category,
    synopsis,
    styleHint,
    chapterIndex,
    chapterTitle,
    quote,
    prefix,
    suffix,
    reason,
    suggestion,
    ruleSummary,
  } = input

  return [
    {
      role: 'system',
      content: `${systemPrompt}

你是中文短篇小说改稿编辑，只重写指定的一小段文字。只输出改写后的片段本身，不要解释、不要引号、不要标题、不要列表。`,
    },
    {
      role: 'user',
      content: `任务：片段重写（第 ${chapterIndex} 节 · ${chapterTitle || '未命名'}）

作品：${workTitle}（${category}）
简介：${synopsis || '（暂无）'}
风格要求：${styleHint}

问题说明：
${reason || '（未填写）'}
修改建议：
${suggestion || '（未填写）'}

当前规则包摘要：
${ruleSummary}

上下文（仅供衔接，不要重写、不要输出）：
…${prefix}
【待改写片段】
<<<
${quote}
>>>
${suffix}…

改写要求：
- 只解决上面这一条问题，其他情节事实、人物关系、时间地点与信息量保持不变
- 保持原有文风、人称与时态，篇幅与原文相当（约为原片段的 0.7–1.5 倍）
- 与前后文自然衔接，不要重复前文已出现的句子
- 一句一行，只输出这一段的替换文本，不要复述上下文
- 只做文风自然化，不做任何「降 AI 率 / 过检测」处理`,
    },
  ]
}

/** 清洗模型返回的替换文本：去标签、去引号、压成一句一行；空结果由调用方判失败 */
export function sanitizeReplacement(raw: string, quote: string): string {
  let text = raw.replace(/\r\n/g, '\n').trim()
  text = text.replace(/^(改写|重写|替换)(后的片段)?[:：]\s*/, '')
  text = text.replace(/^["“「『']+/, '').replace(/["”」』']+$/, '').trim()
  text = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n')
  if (text === quote.trim()) return ''
  return text
}
