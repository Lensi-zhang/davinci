/**
 * 故事状态与 token 预算装配：只服务工作室，写作页保持原有 tail/clip 逻辑不变。
 * 任务 spec 里只保存 StoryContextPlan 与状态版本，装配过程本身是纯函数，可重放。
 */
import { uid } from '../text'
import {
  DEFAULT_STORY_CONTEXT_PLAN,
  countWords,
  planLength,
  type Chapter,
  type OutlineBeat,
  type SceneState,
  type StoryContextPlan,
  type StoryState,
  type StoryThread,
  type StoryTruth,
  type Topic,
  type Work,
} from './models'

/** FNV-1a：给上下文与正文生成稳定的短摘要，便于任务溯源 */
export function hashText(text: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

/** 粗略 token 估算：中文按 1 token/字，其他按 3.5 字符/token */
export function estimateTokens(text: string): number {
  if (!text) return 0
  const cjk = text.match(/[\u3400-\u4dbf\u4e00-\u9fff]/g)?.length ?? 0
  const other = Math.max(0, text.length - cjk)
  return Math.ceil(cjk * 1.05 + other / 3.5)
}

function trimToTokens(text: string, budget: number): string {
  if (budget <= 0) return ''
  if (estimateTokens(text) <= budget) return text
  const maxChars = Math.max(0, Math.floor(budget))
  const sliced = text.slice(0, maxChars)
  const cut = Math.max(sliced.lastIndexOf('\n'), sliced.lastIndexOf('。'), sliced.lastIndexOf('；'))
  return `${cut > 20 ? sliced.slice(0, cut + 1) : sliced}…`
}

type ContextSection = {
  key: string
  title: string
  share: number
  priority: number
  body: string
}

export type AssembledStoryContext = {
  text: string
  tokens: number
  included: string[]
  omitted: string[]
  hash: string
  plan: StoryContextPlan
}

function threadLine(thread: StoryThread): string {
  const flag = thread.status === 'paid' ? '已回收' : '未回收'
  return `- [${flag}] 埋于第 ${thread.plantedAt} 节 → 计划第 ${thread.payoffAt} 节回收：${thread.label}`
}

function truthLine(truth: StoryTruth): string {
  return `- [${truth.readerKnown ? '读者已知' : '仅作者知道'}]${truth.revealAt ? `（计划第 ${truth.revealAt} 节揭示）` : ''}${truth.text}`
}

/**
 * 按相关性切片：当前位置/约束/下一章承诺必带，伏笔只带未回收或即将回收的，
 * 作者真相按 token 预算裁剪；超预算的段落记入 omitted，不静默丢失。
 */
export function assembleStoryContext(
  state: StoryState,
  chapterIndex: number,
  plan: StoryContextPlan = DEFAULT_STORY_CONTEXT_PLAN,
  options: { previousTail?: string } = {},
): AssembledStoryContext {
  const position = state.position
  // 重跑前面的章节时，状态里的「上一节结尾」可能来自更后面的章节，此时退回上一节正文
  const stateIsPrevious = position.chapterIndex === chapterIndex - 1
  const lastScene = ((stateIsPrevious ? position.lastScene : '') || options.previousTail || '').trim()
  const lastSceneText = lastScene
    ? lastScene.slice(Math.max(0, lastScene.length - Math.max(120, plan.positionChars)))
    : '（开篇，暂无前文）'
  const currentPromise =
    state.promises.find((item) => item.chapterIndex === chapterIndex)?.text ?? '（无显式承诺）'
  const openThreads = [...state.threads]
    .sort((a, b) => {
      if (a.status !== b.status) return a.status === 'open' ? -1 : 1
      return a.payoffAt - b.payoffAt
    })
    .filter((thread) => thread.status === 'open' || thread.payoffAt >= chapterIndex)
    .slice(0, plan.threadLimit)

  const sections: ContextSection[] = [
    {
      key: 'position',
      title: '当前位置',
      share: 0.24,
      priority: 0,
      body: [
        `正在写第 ${chapterIndex} 节「${position.chapterTitle || '未命名'}」，已完成 ${position.wordsDone} 字。`,
        `上一节结尾：${lastSceneText}`,
      ].join('\n'),
    },
    {
      key: 'scene',
      title: '上一节结束时的场景状态',
      share: 0.18,
      priority: 0,
      body: state.sceneState
        ? [
            `地点：${state.sceneState.location || '未注明'}`,
            `时间：${state.sceneState.time || '未注明'}`,
            `在场：${state.sceneState.cast.length ? state.sceneState.cast.join('、') : '未注明'}`,
            `未完成动作：${state.sceneState.openAction || '无'}`,
            `手中物件：${state.sceneState.heldItems.length ? state.sceneState.heldItems.join('、') : '无'}`,
          ].join('\n')
        : '（旧作品暂无结构化场景状态，请从上一节结尾画面接续）',
    },
    {
      key: 'constraints',
      title: '硬性约束',
      share: 0.2,
      priority: 0,
      body: [
        `视角：${state.constraints.pov}`,
        `时间线：${state.constraints.timeline}`,
        state.constraints.style ? `文风：${state.constraints.style}` : '',
        ...state.constraints.mustKeep.map((item) => `必须保持：${item}`),
        ...state.constraints.taboo.map((item) => `禁止：${item}`),
      ]
        .filter(Boolean)
        .join('\n'),
    },
    {
      key: 'promise',
      title: '下一章承诺',
      share: 0.16,
      priority: 0,
      body: `第 ${chapterIndex} 节必须兑现：${currentPromise}`,
    },
    {
      key: 'threads',
      title: '伏笔账本',
      share: 0.22,
      priority: 1,
      body: openThreads.length ? openThreads.map(threadLine).join('\n') : '（暂无待回收伏笔）',
    },
    {
      key: 'truths',
      title: '作者真相与读者已知',
      share: 0.28,
      priority: 2,
      body: state.truths.length
        ? state.truths.map(truthLine).join('\n')
        : '（暂无额外设定）',
    },
  ]

  const enabled = plan.includeTruths ? sections : sections.filter((item) => item.key !== 'truths')
  let remaining = Math.max(120, plan.budgetTokens)
  const included: string[] = []
  const omitted: string[] = []
  const blocks: string[] = []

  for (const section of enabled) {
    const bodyTokens = estimateTokens(section.body)
    const quota = Math.max(30, Math.floor(plan.budgetTokens * section.share))
    if (bodyTokens <= Math.min(quota, remaining)) {
      blocks.push(`### ${section.title}\n${section.body}`)
      remaining -= bodyTokens
      included.push(section.key)
      continue
    }
    if (remaining < 40) {
      omitted.push(section.key)
      continue
    }
    const trimmed = trimToTokens(section.body, Math.min(quota, remaining))
    if (!trimmed) {
      omitted.push(section.key)
      continue
    }
    blocks.push(`### ${section.title}\n${trimmed}`)
    remaining -= estimateTokens(trimmed)
    included.push(section.key)
    if (trimmed.length < section.body.length) omitted.push(`${section.key}:trimmed`)
  }

  const text = blocks.join('\n\n')
  return {
    text,
    tokens: estimateTokens(text),
    included,
    omitted,
    hash: hashText(`${state.version}|${chapterIndex}|${text}`),
    plan,
  }
}

/** 大纲落库后初始化故事状态：从选题与大纲推导位置、约束、伏笔、承诺、真相 */
export function buildInitialStoryState(input: {
  work: Work
  topic: Topic | null
  outline: OutlineBeat[]
  styleHint: string
}): StoryState {
  const { work, topic, outline, styleHint } = input
  const plan = planLength(work.targetWords)
  const lastIndex = outline[outline.length - 1]?.index ?? plan.segments
  const threads: StoryThread[] = outline.slice(0, -1).map((beat) => ({
    id: uid('thread'),
    label: beat.summary || beat.title,
    plantedAt: beat.index,
    payoffAt: lastIndex,
    status: 'open',
  }))
  if (topic?.payoff) {
    threads.push({
      id: uid('thread'),
      label: topic.payoff,
      plantedAt: 1,
      payoffAt: lastIndex,
      status: 'open',
    })
  }

  const truths: StoryTruth[] = []
  if (topic?.hook) {
    truths.push({ id: uid('truth'), text: `读者已知：${topic.hook}`, readerKnown: true })
  }
  if (topic?.conflict) {
    truths.push({
      id: uid('truth'),
      text: `核心冲突（作者掌握）：${topic.conflict}`,
      readerKnown: false,
      revealAt: lastIndex,
    })
  }
  if (topic?.payoff) {
    truths.push({
      id: uid('truth'),
      text: `结局落点（仅作者知道）：${topic.payoff}`,
      readerKnown: false,
      revealAt: lastIndex,
    })
  }

  return {
    version: 1,
    updatedAt: Date.now(),
    position: {
      chapterIndex: outline[0]?.index ?? 1,
      chapterTitle: outline[0]?.title ?? '',
      lastScene: '',
      wordsDone: 0,
    },
    constraints: {
      pov: '第三人称限知，跟随主角',
      timeline: `顺叙，共 ${outline.length} 节`,
      style: styleHint.slice(0, 120),
      mustKeep: [topic?.cast, topic?.conflict].filter((item): item is string => Boolean(item)),
      taboo: ['不出现平台禁止的敏感内容', '不写与主线无关的支线'],
    },
    threads,
    promises: outline.map((beat) => ({
      chapterIndex: beat.index,
      text: beat.summary || beat.title,
    })),
    truths,
    sceneState: {
      location: outline[0]?.scene?.location ?? '',
      time: outline[0]?.scene?.time ?? '',
      cast: outline[0]?.scene?.cast ?? [],
      openAction: '',
      heldItems: outline[0]?.mustUse ?? [],
    },
  }
}

/**
 * 一节写完后的结构化场景状态：地点/时间/在场沿用本节大纲，
 * 未完成动作取最后一个画面，手中物件取本节必须出现的道具。
 */
export function advanceSceneState(
  base: SceneState | undefined,
  beat: OutlineBeat | undefined,
  content: string,
): SceneState {
  const lines = content
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  const lastLine = lines[lines.length - 1] ?? ''
  return {
    location: beat?.scene?.location || base?.location || '',
    time: beat?.scene?.time || base?.time || '',
    cast: beat?.scene?.cast?.length ? beat.scene.cast : (base?.cast ?? []),
    openAction: lastLine.slice(-160),
    heldItems: beat?.mustUse?.length ? beat.mustUse.slice(-4) : (base?.heldItems ?? []),
  }
}

/** 单节写完后推进状态：位置、末段画面、伏笔回收、真相揭示 */
export function advanceStoryState(input: {
  work: Work
  chapters: Chapter[]
  chapter: Chapter
  content: string
}): StoryState {
  const { work, chapters, chapter } = input
  const base = work.storyState ?? buildInitialStoryState({
    work,
    topic: null,
    outline: work.outline,
    styleHint: '',
  })
  const content = input.content.trim()
  const wordsDone = chapters.reduce(
    (sum, item) => sum + (item.id === chapter.id ? countWords(content) : item.words),
    0,
  )
  // 重跑前面的章节时不把「当前位置」倒回去，只更新总字数
  const keepLater = base.position.chapterIndex > chapter.index
  return {
    ...base,
    version: base.version + 1,
    updatedAt: Date.now(),
    position: keepLater
      ? { ...base.position, wordsDone }
      : {
          chapterIndex: chapter.index,
          chapterTitle: chapter.title,
          lastScene: content.slice(Math.max(0, content.length - 240)),
          wordsDone,
        },
    threads: base.threads.map((thread) =>
      thread.payoffAt <= chapter.index ? { ...thread, status: 'paid' } : thread,
    ),
    truths: base.truths.map((truth) =>
      truth.revealAt && truth.revealAt <= chapter.index
        ? { ...truth, readerKnown: true }
        : truth,
    ),
    sceneState: keepLater
      ? base.sceneState
      : advanceSceneState(
          base.sceneState,
          work.outline.find((beat) => beat.index === chapter.index),
          content,
        ),
  }
}

export function openThreads(state?: StoryState): StoryThread[] {
  return state ? state.threads.filter((thread) => thread.status === 'open') : []
}

// ---------- 状态卡编辑：纯文本 ↔ StoryState ----------

export type StoryStateDraft = {
  pov: string
  timeline: string
  style: string
  mustKeep: string
  taboo: string
  threads: string
  promises: string
  truths: string
}

export function toStoryStateDraft(state: StoryState): StoryStateDraft {
  return {
    pov: state.constraints.pov,
    timeline: state.constraints.timeline,
    style: state.constraints.style,
    mustKeep: state.constraints.mustKeep.join('\n'),
    taboo: state.constraints.taboo.join('\n'),
    threads: state.threads
      .map(
        (thread) =>
          `[${thread.status === 'paid' ? '已回收' : '未回收'}] 埋${thread.plantedAt}→收${thread.payoffAt} ${thread.label}`,
      )
      .join('\n'),
    promises: state.promises.map((item) => `第${item.chapterIndex}节：${item.text}`).join('\n'),
    truths: state.truths
      .map(
        (truth) =>
          `[${truth.readerKnown ? '已知' : '隐藏'}]${truth.revealAt ? `@${truth.revealAt}` : ''} ${truth.text}`,
      )
      .join('\n'),
  }
}

function lines(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
}

export function applyStoryStateDraft(state: StoryState, draft: StoryStateDraft): StoryState {
  const threads: StoryThread[] = lines(draft.threads).map((line) => {
    const matched = /^\[?(未回收|已回收)\]?\s*埋\s*(\d+)\s*[→>-]\s*收\s*(\d+)\s+(.+)$/.exec(line)
    if (!matched) {
      return {
        id: uid('thread'),
        label: line.replace(/^\[?(未回收|已回收)\]?\s*/, ''),
        plantedAt: 1,
        payoffAt: state.promises.length || 1,
        status: 'open',
      }
    }
    return {
      id: uid('thread'),
      label: matched[4].trim(),
      plantedAt: Number(matched[2]),
      payoffAt: Number(matched[3]),
      status: matched[1] === '已回收' ? 'paid' : 'open',
    }
  })
  const promises = lines(draft.promises).map((line) => {
    const matched = /^第\s*(\d+)\s*节[:：]\s*(.+)$/.exec(line)
    return matched
      ? { chapterIndex: Number(matched[1]), text: matched[2].trim() }
      : { chapterIndex: 0, text: line }
  })
  const truths: StoryTruth[] = lines(draft.truths).map((line) => {
    const matched = /^\[?(已知|隐藏)\]?(?:@(\d+))?\s*(.+)$/.exec(line)
    return {
      id: uid('truth'),
      text: matched ? matched[3].trim() : line,
      readerKnown: matched ? matched[1] === '已知' : false,
      revealAt: matched && matched[2] ? Number(matched[2]) : undefined,
    }
  })
  return {
    ...state,
    version: state.version + 1,
    updatedAt: Date.now(),
    constraints: {
      pov: draft.pov.trim() || '第三人称限知，跟随主角',
      timeline: draft.timeline.trim(),
      style: draft.style.trim(),
      mustKeep: lines(draft.mustKeep),
      taboo: lines(draft.taboo),
    },
    threads,
    promises,
    truths,
  }
}
