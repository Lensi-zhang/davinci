import type { ChatMessage } from '../../types'
import { asRecord, asText, asTextList, extractJsonArray } from './json'

export const TOPIC_PROMPT_VERSION = 'topic-v2'

export type ParsedTopic = {
  title: string
  titleCandidates: string[]
  tags: string[]
  hook: string
  conflict: string
  cast: string
  payoff: string
}

export function buildTopicMessages(input: {
  systemPrompt: string
  rankingText: string
  category: string
  count: number
  styleHint: string
}): ChatMessage[] {
  const { systemPrompt, rankingText, category, count, styleHint } = input
  return [
    {
      role: 'system',
      content: `${systemPrompt}

你是一位中文短篇小说的策划编辑，擅长把榜单趋势翻译成可执行的选题。你只输出 JSON，不写解释。`,
    },
    {
      role: 'user',
      content: `任务：生成选题卡（${count} 张，题材方向：${category}）

下面是用户手动录入的榜单条目（仅作趋势参考，不是平台实时数据）：
${rankingText || '（本次没有榜单条目，按题材常规趋势处理）'}

写作风格要求：${styleHint}

番茄短篇口径：短篇按 12000 字以上计，选题要能在一万字上下完成完整闭环，不依赖长篇铺垫。
只输出 JSON 数组，不要 Markdown 代码块，不要任何解释。每个对象字段：
{
  "title": "选题名（12 字以内）",
  "titleCandidates": ["书名候选1", "书名候选2", "书名候选3"],
  "tags": ["标签1", "标签2"],
  "hook": "一句话开篇钩子，要具体到场景与反常细节",
  "conflict": "一句话核心冲突",
  "cast": "主要人物组合，一句话",
  "payoff": "情绪落点/爽点，一句话"
}`,
    },
  ]
}

export function parseTopics(raw: string): ParsedTopic[] {
  const list = extractJsonArray(raw)
  const topics = list
    .map((item) => {
      const record = asRecord(item)
      const title = asText(record.title).slice(0, 24)
      const hook = asText(record.hook)
      const conflict = asText(record.conflict)
      if (!title || (!hook && !conflict)) return null
      const candidates = asTextList(record.titleCandidates, 3).map((text) => text.slice(0, 24))
      return {
        title,
        titleCandidates: candidates.length ? candidates : [title],
        tags: asTextList(record.tags, 4).map((tag) => tag.slice(0, 12)),
        hook,
        conflict,
        cast: asText(record.cast),
        payoff: asText(record.payoff),
      }
    })
    .filter((item): item is ParsedTopic => Boolean(item))

  if (!topics.length) throw new Error('模型没有给出可用的选题卡，请重试')
  return topics.slice(0, 5)
}
