import type { ChatMessage } from '../../types'
import { MAX_SEGMENTS, type LengthPlan, type Topic } from '../models'
import { asRecord, asText, extractJsonArray } from './json'

export const OUTLINE_PROMPT_VERSION = 'outline-v2'

export type ParsedBeat = { title: string; summary: string; targetWords?: number }

export function buildOutlineMessages(input: {
  systemPrompt: string
  topic: Topic
  plan: LengthPlan
  styleHint: string
}): ChatMessage[] {
  const { systemPrompt, topic, plan, styleHint } = input
  return [
    {
      role: 'system',
      content: `${systemPrompt}

你是中文短篇小说的结构编辑，负责把选题拆成可直接写作的分节大纲。只输出 JSON。`,
    },
    {
      role: 'user',
      content: `任务：生成大纲（${plan.segments} 节，总字数约 ${plan.total} 字，单节约 ${plan.wordsPerSegment} 字）

选题：${topic.title}
开篇钩子：${topic.hook}
核心冲突：${topic.conflict}
人物：${topic.cast}
情绪落点：${topic.payoff}
风格要求：${styleHint}

番茄短篇结构要求：
- 第 1 节必须在前三行出现冲突或反常事实，让读者立刻知道这篇要讲什么
- 每节都要有一个小高潮或转折，节与节之间用具体钩子衔接
- 最后一节完成反转或情绪落点，并回收前文埋下的伏笔
- 不写与主线无关的支线，不为凑字数注水

只输出 JSON 数组，不要 Markdown 代码块：
[{"title": "本节标题（10 字以内）", "summary": "本节写什么、转折点在哪（60 字以内）", "targetWords": ${plan.wordsPerSegment}}]`,
    },
  ]
}

export function parseBeats(raw: string, expected = 8): ParsedBeat[] {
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

  const minRequired = Math.min(3, expected)
  if (beats.length < minRequired) throw new Error('模型给的大纲节数不足，请重试')
  return beats.slice(0, Math.min(MAX_SEGMENTS, expected))
}
