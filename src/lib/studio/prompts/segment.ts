import type { ChatMessage } from '../../types'
import { toOneSentencePerLine } from '../../text'
import type { OutlineBeat } from '../models'

export const SEGMENT_PROMPT_VERSION = 'segment-v2'

export function buildSegmentMessages(input: {
  systemPrompt: string
  workTitle: string
  category: string
  synopsis: string
  styleHint: string
  beat: OutlineBeat
  nextBeatTitle?: string
  /** token 预算装配后的故事状态切片；为空时提示模型按大纲独立完成 */
  storyContext: string
  targetWords: number
  oneSentence?: boolean
}): ChatMessage[] {
  const {
    systemPrompt,
    workTitle,
    category,
    synopsis,
    styleHint,
    beat,
    nextBeatTitle,
    storyContext,
    targetWords,
    oneSentence = true,
  } = input

  const low = Math.max(300, Math.round(targetWords * 0.9))
  const high = Math.max(low + 80, Math.round(targetWords * 1.1))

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

故事状态（按相关性切片，供你保持连贯，不要在正文里复述这些条目）：
${storyContext || '（暂无故事状态，按大纲独立完成本节）'}

${nextBeatTitle ? `下一节是「${nextBeatTitle}」，本节结尾要给读者留下继续读的理由。` : '本节是最后一节，需要回收伏笔并完成情绪落点。'}

番茄短篇写法：
- 开篇三行内给具体冲突或反常事实，不要铺垫环境
- 每 300–500 字至少推进一次信息或情绪，避免整段回忆与总结
- 对话与动作推动情节，具体细节优先，少用大段抒情
- 结尾落在具体的画面、动作或决定上
- 单节正文控制在 ${low}–${high} 字
${oneSentence ? '- 排版：一句一行，对话单独成行，不要写大段连续段落' : ''}

注意：只做文风自然化，不针对任何检测工具做规避处理。`,
    },
  ]
}

/** 去掉模型偶尔加上来的小标题、说明行与包裹引号，并整理为一句一行 */
export function sanitizeSegment(raw: string, options: { oneSentence?: boolean } = {}): string {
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
  const body = lines.join('\n').trim()
  return options.oneSentence === false ? body : toOneSentencePerLine(body)
}
