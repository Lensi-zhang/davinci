import type { ChatMessage } from '../../types'
import type { Topic } from '../models'
import { asRecord, asText, extractJsonArray } from './json'

export const OUTLINE_PROMPT_VERSION = 'outline-v1'

export type ParsedBeat = { title: string; summary: string; targetWords?: number }

export function buildOutlineMessages(input: {
  systemPrompt: string
  topic: Topic
  lengthTarget: number
  beatCount: number
  styleHint: string
}): ChatMessage[] {
  const { systemPrompt, topic, lengthTarget, beatCount, styleHint } = input
  return [
    {
      role: 'system',
      content: `${systemPrompt}

你是中文短篇小说的结构编辑，负责把选题拆成可直接写作的分节大纲。只输出 JSON。`,
    },
    {
      role: 'user',
      content: `任务：生成大纲（${beatCount} 节，总字数约 ${lengthTarget} 字）

选题：${topic.title}
开篇钩子：${topic.hook}
核心冲突：${topic.conflict}
人物：${topic.cast}
情绪落点：${topic.payoff}
风格要求：${styleHint}

要求：
- 第 1 节必须在开头三行内出现冲突或反常事实
- 每节都要有明确转折点，节与节之间用钩子衔接
- 最后一节回收前文伏笔，给出完整的情绪落点

只输出 JSON 数组，不要 Markdown 代码块：
[{"title": "本节标题（10 字以内）", "summary": "本节写什么、转折点在哪（60 字以内）", "targetWords": 1000}]`,
    },
  ]
}

export function parseBeats(raw: string): ParsedBeat[] {
  const list = extractJsonArray(raw)
  const beats = list
    .map((item): ParsedBeat | null => {
      const record = asRecord(item)
      const title = asText(record.title).slice(0, 30)
      const summary = asText(record.summary).slice(0, 200)
      const targetWords = Number(record.targetWords)
      if (!title && !summary) return null
      return {
        title: title || summary.slice(0, 12),
        summary,
        targetWords: Number.isFinite(targetWords) && targetWords > 0 ? Math.round(targetWords) : undefined,
      }
    })
    .filter((item): item is ParsedBeat => item !== null)

  if (beats.length < 3) throw new Error('模型给的大纲节数不足，请重试')
  return beats.slice(0, 8)
}
