import type { ChatMessage } from '../../types'
import { SEGMENT_MAX_WORDS, SEGMENT_MIN_WORDS, type OutlineBeat } from '../models'

export const SEGMENT_PROMPT_VERSION = 'segment-v1'

export function buildSegmentMessages(input: {
  systemPrompt: string
  workTitle: string
  category: string
  synopsis: string
  styleHint: string
  beat: OutlineBeat
  nextBeatTitle?: string
  previousTail: string
  targetWords: number
}): ChatMessage[] {
  const {
    systemPrompt,
    workTitle,
    category,
    synopsis,
    styleHint,
    beat,
    nextBeatTitle,
    previousTail,
    targetWords,
  } = input

  const low = Math.min(SEGMENT_MIN_WORDS, Math.max(300, Math.round(targetWords * 0.9)))
  const high = Math.max(SEGMENT_MAX_WORDS, Math.round(targetWords * 1.1))

  return [
    {
      role: 'system',
      content: `${systemPrompt}

你是中文短篇小说作者，按大纲写正文。只输出这一节的正文，不要标题、不要说明、不要列表。`,
    },
    {
      role: 'user',
      content: `任务：撰写第 ${beat.index} 节正文

作品：${workTitle}（${category}）
简介：${synopsis || '（暂无）'}
风格要求：${styleHint}

本节大纲：
标题：${beat.title}
内容与转折：${beat.summary}
目标字数：${targetWords} 字（可接受 ${low}–${high} 字）

前文结尾（用于衔接，不要重复）：
${previousTail || '（这是第一节，没有前文）'}

${nextBeatTitle ? `下一节是「${nextBeatTitle}」，本节结尾要给读者留下继续读的理由。` : '本节是最后一节，需要回收伏笔并完成情绪落点。'}

写作要求：
- 直接开始写正文，不要在开头重复标题或写「第 X 节」
- 保持与前文一致的人物、时间线与语气
- 具体场景与动作优先，避免总结式叙述和大段抒情
- 结尾落在具体的画面或决定上
- 单节正文控制在 ${low}–${high} 字`,
    },
  ]
}

/** 去掉模型偶尔加上来的小标题、说明行与包裹引号 */
export function sanitizeSegment(raw: string): string {
  let text = raw.replace(/\r\n/g, '\n').trim()
  text = text.replace(/^["“「']+/, '').replace(/["”」']+$/, '').trim()
  const lines = text.split('\n')
  while (lines.length > 1) {
    const first = lines[0].trim()
    const looksLikeHeading =
      /^#{1,6}\s/.test(first) ||
      /^第\s*[一二三四五六七八九十0-9]+\s*节/.test(first) ||
      /^【?本节/.test(first) ||
      first.length === 0
    if (!looksLikeHeading) break
    lines.shift()
  }
  return lines.join('\n').trim()
}
