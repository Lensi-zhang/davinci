/**
 * 机械化审读清单：全部由本地确定性规则计算，不调用模型，用于导出前逐项自查。
 * 与合规报告的区别是：这里只做「能不能发」的机械判断，不给主观文学评价。
 */
import {
  TARGET_TOLERANCE,
  countWords,
  planLength,
  type Chapter,
  type ChecklistItem,
  type Finding,
  type Work,
} from '../models'
import { effectiveChapterMinWords, type Rulepack } from './rulepack'
import { openThreads } from '../story'
import {
  CROSS_CHAPTER_REPEAT_LIMIT,
  formatRepeatRate,
  isRepeatFlagged,
} from '../quality/repeat'

export function buildMechanicalChecklist(input: {
  work: Work
  chapters: Chapter[]
  rulepack: Rulepack
  findings?: Finding[]
}): ChecklistItem[] {
  const { work, chapters, rulepack, findings = [] } = input
  const sorted = [...chapters].sort((a, b) => a.index - b.index)
  const plan = planLength(work.targetWords)
  const minWords = effectiveChapterMinWords(work.targetWords, rulepack)
  const total = sorted.reduce((sum, chapter) => sum + countWords(chapter.content), 0)
  const items: ChecklistItem[] = []

  const ratio = plan.total > 0 ? total / plan.total : 1
  items.push({
    id: 'total.words',
    label: `总字数 ${total.toLocaleString()} / 目标 ${plan.total.toLocaleString()}`,
    status: Math.abs(ratio - 1) <= TARGET_TOLERANCE ? 'pass' : 'warn',
    detail: `允许偏差 ±${Math.round(TARGET_TOLERANCE * 100)}%`,
  })

  items.push({
    id: 'segments.count',
    label: `分段数 ${sorted.length} / 档位公式 ${plan.segments}`,
    status: sorted.length === plan.segments ? 'pass' : 'warn',
    detail: plan.custom ? '自定义字数档位按每节约 1000 字推导' : '预设档位使用固定分段数',
  })

  const short = sorted.filter((chapter) => chapter.content.trim() && countWords(chapter.content) < minWords)
  items.push({
    id: 'segments.min',
    label: `单节字数下限 ${minWords}`,
    status: short.length ? 'warn' : 'pass',
    detail: short.length ? `${short.length} 节低于下限` : '全部达标',
  })

  const empty = sorted.filter((chapter) => !chapter.content.trim())
  items.push({
    id: 'segments.empty',
    label: '无空章节',
    status: empty.length ? 'fail' : 'pass',
    detail: empty.length ? `${empty.length} 节还没有正文` : '全部有正文',
  })

  const synopsis = work.synopsis.trim()
  const synopsisOk = Boolean(synopsis) && synopsis.length <= rulepack.platformRules.synopsisMax
  items.push({
    id: 'meta.synopsis',
    label: '简介完整且不超长',
    status: synopsisOk ? 'pass' : 'warn',
    detail: synopsis
      ? `${synopsis.length} / ${rulepack.platformRules.synopsisMax} 字`
      : '简介为空',
  })

  items.push({
    id: 'meta.title',
    label: '书名长度',
    status: work.title.length <= rulepack.platformRules.titleMax ? 'pass' : 'warn',
    detail: `${work.title.length} / ${rulepack.platformRules.titleMax} 字`,
  })

  const sensitive = findings.filter((item) => item.dimension === 'sensitive')
  const blocked = sensitive.filter((item) => item.level === 'block')
  items.push({
    id: 'sensitive.terms',
    label: '自研敏感词规则',
    status: blocked.length ? 'fail' : sensitive.length ? 'warn' : 'pass',
    detail: sensitive.length ? `命中 ${sensitive.length} 处（阻断 ${blocked.length} 处）` : '未命中',
  })

  const plagiarism = findings.filter(
    (item) => item.dimension === 'plagiarism' && item.level !== 'info',
  )
  items.push({
    id: 'similarity.reference',
    label: '自有作品与参考库相似度',
    status: plagiarism.some((item) => item.level === 'block')
      ? 'fail'
      : plagiarism.length
        ? 'warn'
        : 'pass',
    detail: plagiarism.length ? `相似片段 ${plagiarism.length} 处` : '未发现明显重合',
  })

  const label = work.aiLabel
  const aiChapters = sorted.filter((chapter) => chapter.aiAssisted)
  items.push({
    id: 'ai.explicit',
    label: '显式 AI 标识',
    status: !aiChapters.length || label?.explicit.enabled ? 'pass' : 'fail',
    detail: aiChapters.length
      ? label?.explicit.enabled
        ? '导出会附带文字声明'
        : '存在 AI 正文但未开启显式标识'
      : '没有 AI 参与章节',
  })
  items.push({
    id: 'ai.implicit',
    label: '隐式元数据',
    status: !aiChapters.length || label?.implicit.enabled ? 'pass' : 'warn',
    detail: label?.implicit.enabled ? '导出会内嵌生成信息' : '导出不会内嵌生成信息',
  })
  const recorded = new Set(label?.records.map((record) => record.chapterId) ?? [])
  const missingRecords = aiChapters.filter((chapter) => !recorded.has(chapter.id))
  items.push({
    id: 'ai.records',
    label: '生成记录',
    status: missingRecords.length ? 'warn' : 'pass',
    detail: missingRecords.length ? `${missingRecords.length} 节缺少生成记录` : `${recorded.size} 条记录`,
  })

  const open = openThreads(work.storyState)
  items.push({
    id: 'story.threads',
    label: '伏笔回收',
    status: open.length ? 'warn' : 'pass',
    detail: open.length ? `${open.length} 条伏笔未回收` : '伏笔账本已清空',
  })

  const paragraphs = sorted.flatMap((chapter) =>
    chapter.content
      .split(/\n+/)
      .map((line) => line.trim())
      .filter(Boolean),
  )
  const longLines = paragraphs.filter((line) => line.length > 120)
  const layoutRatio = paragraphs.length ? longLines.length / paragraphs.length : 0
  items.push({
    id: 'format.one_line',
    label: '一句一行排版',
    status: layoutRatio <= 0.15 ? 'pass' : 'warn',
    detail: paragraphs.length
      ? `${longLines.length} / ${paragraphs.length} 行超过 120 字`
      : '没有正文',
  })

  const repeated = sorted.filter((chapter) => isRepeatFlagged(chapter.repeatRate))
  items.push({
    id: 'format.repeat',
    label: `跨节 8-gram 重复度（阈值 ${Math.round(CROSS_CHAPTER_REPEAT_LIMIT * 100)}%）`,
    status: repeated.length ? 'warn' : 'pass',
    detail: repeated.length
      ? repeated
          .map((chapter) => `第 ${chapter.index} 节 ${formatRepeatRate(chapter.repeatRate)}`)
          .join('、')
      : '未发现跨节复用句子',
  })

  return items
}
