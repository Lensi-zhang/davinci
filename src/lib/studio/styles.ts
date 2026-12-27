/** 风格预设：只影响提示词片段与温度，不改变数据模型 */
export type StylePreset = {
  id: string
  name: string
  desc: string
  temperature: number
  promptHint: string
}

export const STYLE_PRESETS: StylePreset[] = [
  {
    id: 'shuangwen',
    name: '爽文节奏',
    desc: '前三行给冲突，每节一个小反转',
    temperature: 0.9,
    promptHint:
      '节奏要快：开篇三行内出现具体冲突或反常事实，每节至少一个反转或爽点，对话推动情节，少用大段环境描写。',
  },
  {
    id: 'xuanyi',
    name: '悬疑反转',
    desc: '信息差 + 结尾反转',
    temperature: 0.8,
    promptHint:
      '用信息差制造悬念：先给异常细节，再逐步揭示；每节结尾留一个未解释的钩子，最后一节完成反转且回收前文伏笔。',
  },
  {
    id: 'zhiyu',
    name: '情感治愈',
    desc: '克制的情绪与生活细节',
    temperature: 0.85,
    promptHint:
      '情绪要克制：用具体的动作、物件与日常细节承载情感，避免直接抒情与口号，结尾落在一点点改变上。',
  },
  {
    id: 'dushi',
    name: '都市逆袭',
    desc: '现实困境 + 规则反杀',
    temperature: 0.85,
    promptHint:
      '把冲突放在真实的职场/家庭规则里：用邮件、时间戳、合同等细节支撑反击，不靠巧合，靠信息与准备。',
  },
  {
    id: 'guyan',
    name: '古言权谋',
    desc: '礼法框架内的博弈',
    temperature: 0.8,
    promptHint:
      '语言半文半白但通顺，礼法与身份关系要清晰；冲突通过称谓、座次、赏赐等细节体现，不做现代口语化表达。',
  },
  {
    id: 'natural',
    name: '自然口语',
    desc: '文风自然化：长短句交替，少套话',
    temperature: 0.9,
    promptHint:
      '只做文风自然化：长短句交替，多用具体动作与生活细节，少用「与此同时」「不禁」这类套话，避免整齐排比与总结式收尾；不针对任何检测工具做改写。',
  },
]

export function getStyle(id?: string): StylePreset {
  return STYLE_PRESETS.find((style) => style.id === id) ?? STYLE_PRESETS[0]
}
