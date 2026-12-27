import type { ChatMessage } from '../../types'
import { toOneSentencePerLine } from '../../text'
import type { OutlineBeat, SceneState } from '../models'

export const SEGMENT_PROMPT_VERSION = 'segment-v3'

function sceneBlock(scene?: OutlineBeat['scene']): string {
  if (!scene) return '（大纲未提供结构化场景，按摘要自行确定，但必须与上一节场景连续）'
  return [
    `地点：${scene.location || '未注明'}`,
    `时间：${scene.time || '未注明'}`,
    `在场：${scene.cast.length ? scene.cast.join('、') : '未注明'}`,
  ].join('；')
}

function sceneStateBlock(state?: SceneState): string {
  if (!state || (!state.location && !state.time && !state.openAction)) {
    return '（开篇或暂无场景状态；若是后续章节，请从上一节结尾画面自行接续）'
  }
  return [
    `地点：${state.location || '未注明'}`,
    `时间：${state.time || '未注明'}`,
    `在场：${state.cast.length ? state.cast.join('、') : '未注明'}`,
    `未完成动作：${state.openAction || '无'}`,
    `手中物件：${state.heldItems.length ? state.heldItems.join('、') : '无'}`,
  ].join('\n')
}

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
  /** 上一节结尾钩子与结构化场景状态：开场必须直接接续 */
  previousExitHook?: string
  sceneState?: SceneState
  /** 选题层的钩子/冲突/落点，直接带入正文，避免只靠一句话简介传递 */
  topicHook?: string
  topicConflict?: string
  topicPayoff?: string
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
    previousExitHook,
    sceneState,
    topicHook,
    topicConflict,
    topicPayoff,
    targetWords,
    oneSentence = true,
  } = input

  const low = Math.max(300, Math.round(targetWords * 0.9))
  const high = Math.max(low + 80, Math.round(targetWords * 1.1))

  const fiveElements = [
    `场景：${sceneBlock(beat.scene)}`,
    `目标：${beat.goal || '（未提供，按摘要确定一个可验证的目标）'}`,
    `阻碍：${beat.obstacle || '（未提供，必须给出具体阻力）'}`,
    `转折：${beat.turn || '（未提供，中段必须有局势变化）'}`,
    `结尾钩子：${beat.exitHook || '（未提供，结尾落在具体画面或动作上）'}`,
    `必须出现：${beat.mustUse?.length ? beat.mustUse.join('、') : '（无硬性道具，但需有具体细节）'}`,
  ].join('\n')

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
选题钩子：${topicHook || '（暂无）'}
核心冲突：${topicConflict || '（暂无）'}
情绪落点：${topicPayoff || '（暂无）'}

本节五要素（必须逐项落实，不能写成概述）：
${fiveElements}

本节摘要：${beat.summary || '（暂无）'}
目标字数：${targetWords} 字（可接受 ${low}–${high} 字）

上一节结尾钩子：${previousExitHook || '（本节是开篇，没有上一节）'}

上一节结束时的场景状态：
${sceneStateBlock(sceneState)}

连续性硬约束（优先级高于文采）：
- 开场第一段必须直接承接上一节的最后一个动作或画面，不要重新介绍地点、时间、人物出场
- 禁止重复上一节已经出现的句子、比喻和动作描述；不得再次写“推门”“起身”“回到座位”这类已发生的动作
- 每个动作都要有明确执行者与目的，对话要带说话人和当下意图
- 本节五要素必须全部出现，尤其是 mustUse 里的道具或细节
- 结尾必须落在 exitHook 描述的画面或动作上，并留下继续读的理由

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
