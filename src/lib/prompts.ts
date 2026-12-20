import type { ChatMessage, EditMode } from './types'
import type { IconName } from '../components/Icons'

export type ActionKey =
  | 'continue'
  | 'polish'
  | 'rewrite'
  | 'expand'
  | 'condense'
  | 'summary'
  | 'proofread'
  | 'outline'
  | 'custom'

export type ActionDef = {
  key: ActionKey
  label: string
  desc: string
  icon: IconName
  mode: EditMode
  scope: 'selection' | 'document'
}

export const ACTIONS: ActionDef[] = [
  {
    key: 'continue',
    label: '续写',
    desc: '顺着当前文字往下写',
    icon: 'arrow',
    mode: 'insert',
    scope: 'document',
  },
  {
    key: 'polish',
    label: '润色',
    desc: '让句子更顺、更自然',
    icon: 'sparkle',
    mode: 'replace',
    scope: 'selection',
  },
  {
    key: 'rewrite',
    label: '改写',
    desc: '换一种语气重写',
    icon: 'refresh',
    mode: 'replace',
    scope: 'selection',
  },
  {
    key: 'expand',
    label: '扩写',
    desc: '补充细节与过渡',
    icon: 'expand',
    mode: 'replace',
    scope: 'selection',
  },
  {
    key: 'condense',
    label: '精简',
    desc: '压缩冗余，保留要点',
    icon: 'shrink',
    mode: 'replace',
    scope: 'selection',
  },
  {
    key: 'summary',
    label: '提炼',
    desc: '提炼核心要点',
    icon: 'list',
    mode: 'insert',
    scope: 'document',
  },
  {
    key: 'proofread',
    label: '校对',
    desc: '修正错别字与标点',
    icon: 'check',
    mode: 'replace',
    scope: 'selection',
  },
  {
    key: 'outline',
    label: '大纲',
    desc: '生成结构化写作大纲',
    icon: 'outline',
    mode: 'insert',
    scope: 'document',
  },
]

export const TONES = ['保持原味', '简洁有力', '正式严谨', '生动活泼', '文学抒情', '口语自然']

const TONE_HINT: Record<string, string> = {
  保持原味: '沿用原文的语气与用词习惯，只做必要的调整',
  简洁有力: '句子短促、信息密度高，删掉一切可有可无的修饰',
  正式严谨: '用词准确克制，逻辑清晰，适合报告与公文',
  生动活泼: '多用具体细节与画面感，节奏轻快',
  文学抒情: '注重意象、韵律与情绪，允许更长更舒展的句子',
  口语自然: '像当面交谈一样自然，可以用短句和日常表达',
}

type BuildContext = {
  title: string
  text: string
  hasSelection: boolean
  tone: string
  instruction: string
  systemPrompt: string
}

function contextBlock(ctx: BuildContext): string {
  const where = ctx.hasSelection ? '选中的片段' : '当前全文'
  return `【文档标题】${ctx.title || '未命名'}\n【${where}】\n${ctx.text}`
}

export function buildMessages(action: ActionKey, ctx: BuildContext): ChatMessage[] {
  const system = `${ctx.systemPrompt}

写作要求：
- 直接输出可以放进正文的内容，不要出现「好的」「以下是」这类客套，也不要解释你的做法。
- 保持中文标点与自然分段，不使用 Markdown 加粗来做强调，除非任务本身要求结构化输出。`

  let task = ''

  switch (action) {
    case 'continue':
      task = `请接着下面这段文字继续写下去。
要求：紧接结尾的语气与叙事视角，不重复已经写过的内容，不急着收尾，让段落自然向前推进。篇幅约 400 字。

${contextBlock(ctx)}`
      break
    case 'polish':
      task = `请润色下面这段文字。
要求：修正病句、搭配与用词问题，调整节奏，使表达更流畅自然；不改变原意，不新增事实，篇幅与原文接近。

${contextBlock(ctx)}`
      break
    case 'rewrite':
      task = `请改写下面这段文字，语气要求：${TONE_HINT[ctx.tone] ?? ctx.tone}。
要求：保留原有信息与主旨，改变表达方式，避免与原句雷同。

${contextBlock(ctx)}`
      break
    case 'expand':
      task = `请扩写下面这段文字。
要求：补充细节、例子、因果与过渡，让内容更充实，篇幅约为原文的两倍；不改变原有观点。

${contextBlock(ctx)}`
      break
    case 'condense':
      task = `请精简下面这段文字。
要求：删去重复与冗余，保留全部关键信息，篇幅压缩到原文的 40% 左右。

${contextBlock(ctx)}`
      break
    case 'summary':
      task = `请提炼下面文字的核心内容。
要求：用 3 至 5 条要点输出，每条一行，以「- 」开头，每条不超过 40 字，不要补充原文之外的信息。

${contextBlock(ctx)}`
      break
    case 'proofread':
      task = `请校对下面这段文字。
要求：修正错别字、错误标点、语法与不通顺处，保持原文风格、结构与篇幅不变。只输出校对后的完整正文。

${contextBlock(ctx)}`
      break
    case 'outline':
      task = `请为下面的主题或素材生成一份写作大纲。
要求：用 Markdown 输出，一级标题为文章题目，下面给出 3 至 6 个二级要点，每个要点后用一句话说明该部分要写什么。

${contextBlock(ctx)}`
      break
    case 'custom':
      task = `${ctx.instruction || '请根据下面的内容完成写作任务。'}

${contextBlock(ctx)}`
      break
  }

  return [
    { role: 'system', content: system },
    { role: 'user', content: task },
  ]
}
