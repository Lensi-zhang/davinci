import type { ChatMessage } from '../../types'
import { MAX_SEGMENTS, type BeatScene, type LengthPlan, type Topic } from '../models'
import { asRecord, asText, asTextList, extractJsonArray } from './json'

export const OUTLINE_PROMPT_VERSION = 'outline-v3'

export type ParsedBeat = {
  title: string
  summary: string
  targetWords?: number
  scene?: BeatScene
  goal?: string
  obstacle?: string
  turn?: string
  exitHook?: string
  mustUse?: string[]
}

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

每节必须给出可执行的五要素，不能写“她必须做一次选择”这类空话：
- scene：这一节发生在哪里、什么时间、现场有哪些人（为下一节连续性服务）
- goal：本节主角具体想做成什么（可验证的动作或结果）
- obstacle：阻止她的具体阻力（人、规则、时间、物件）
- turn：本节中段发生的变化（信息、关系或局势）
- exitHook：本节最后一个画面或动作，必须能直接作为下一节开场
- mustUse：本节必须出现的道具、细节或台词（2–4 个）
- summary：150–250 字，写清场景、目标、阻碍、转折与结果，不要写成一句话梗概
- 各节 summary 不得近似重复，也不要把同一场景换个说法再写一遍

只输出 JSON 数组，不要 Markdown 代码块：
[{"title": "本节标题（10 字以内）", "summary": "150–250 字", "targetWords": ${plan.wordsPerSegment}, "scene": {"location": "地点", "time": "时间", "cast": ["在场人物"]}, "goal": "本节目标", "obstacle": "具体阻力", "turn": "中段变化", "exitHook": "结尾画面或动作", "mustUse": ["道具或细节"]}]`,
    },
  ]
}

function parseScene(value: unknown): BeatScene | undefined {
  if (typeof value === 'string' && value.trim()) {
    return { location: value.trim(), time: '', cast: [] }
  }
  const record = asRecord(value)
  const location = asText(record.location)
  const time = asText(record.time)
  const cast = asTextList(record.cast, 6)
  if (!location && !time && !cast.length) return undefined
  return { location, time, cast }
}

export function parseBeats(raw: string, expected = 8): ParsedBeat[] {
  const list = extractJsonArray(raw)
  const beats = list
    .map((item): ParsedBeat | null => {
      const record = asRecord(item)
      const title = asText(record.title).slice(0, 30)
      const summary = asText(record.summary).slice(0, 600)
      const targetWords = Number(record.targetWords)
      if (!title && !summary) return null
      const mustUse = asTextList(record.mustUse, 6)
      return {
        title: title || summary.slice(0, 12),
        summary,
        targetWords: Number.isFinite(targetWords) && targetWords > 0 ? Math.round(targetWords) : undefined,
        scene: parseScene(record.scene),
        goal: asText(record.goal).slice(0, 160) || undefined,
        obstacle: asText(record.obstacle).slice(0, 160) || undefined,
        turn: asText(record.turn).slice(0, 160) || undefined,
        exitHook: asText(record.exitHook).slice(0, 200) || undefined,
        mustUse: mustUse.length ? mustUse : undefined,
      }
    })
    .filter((item): item is ParsedBeat => item !== null)

  const minRequired = Math.min(3, expected)
  if (beats.length < minRequired) throw new Error('模型给的大纲节数不足，请重试')
  return beats.slice(0, Math.min(MAX_SEGMENTS, expected))
}

function normalizeSummary(text: string): string {
  return text.replace(/[^\u4e00-\u9fff0-9a-zA-Z]/g, '')
}

function bigrams(text: string): Set<string> {
  const set = new Set<string>()
  for (let i = 0; i < text.length - 1; i += 1) set.add(text.slice(i, i + 2))
  return set
}

/** 两节 summary 的字符二元组 Jaccard 相似度；用于拦截“换个说法重写同一节” */
export function summarySimilarity(left: string, right: string): number {
  const a = normalizeSummary(left)
  const b = normalizeSummary(right)
  if (!a || !b) return 0
  const setA = bigrams(a)
  const setB = bigrams(b)
  let hit = 0
  for (const gram of setA) if (setB.has(gram)) hit += 1
  return hit / (setA.size + setB.size - hit || 1)
}

export const SUMMARY_DUPLICATE_THRESHOLD = 0.75

export function findDuplicateSummary(beats: ParsedBeat[]): { first: number; second: number; score: number } | null {
  for (let i = 0; i < beats.length; i += 1) {
    for (let j = i + 1; j < beats.length; j += 1) {
      const score = summarySimilarity(beats[i].summary, beats[j].summary)
      if (score >= SUMMARY_DUPLICATE_THRESHOLD) {
        return { first: i + 1, second: j + 1, score }
      }
    }
  }
  return null
}
