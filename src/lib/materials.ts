import type { ChatMessage } from './types'
import { uid } from './text'

export type Material = {
  id: string
  title: string
  category: string
  heat: '常青' | '上升' | '新爆' | '经典'
  tags: string[]
  hook: string
  conflict: string
  cast: string
  note: string
  source: 'builtin' | 'ai'
}

const CUSTOM_KEY = 'davinci.materials.v1'

export const CATEGORIES = ['都市', '玄幻', '古言', '现言', '悬疑', '科幻', '历史', '新媒体']

export const BUILTIN_MATERIALS: Material[] = [
  {
    id: 'm-urban-1',
    title: '看见寿命的普通人',
    category: '都市',
    heat: '上升',
    tags: ['都市异能', '系统感', '轻爽文'],
    hook: '他第一次看见别人头顶的数字，是在母亲病房门口——护士是 62，母亲是 0.4。',
    conflict: '能力带来的是选择：救人会暴露自己，不救则夜夜难眠。',
    cast: '克制的主角 + 急着要答案的家人 + 一个同样看得见的对手',
    note: '把「能不能改」写成道德与代价的拉锯，而不是简单打脸。',
    source: 'builtin',
  },
  {
    id: 'm-urban-2',
    title: '实习生反杀',
    category: '都市',
    heat: '常青',
    tags: ['职场', '逆袭', '强爽'],
    hook: '转正答辩那天，领导笑着说："你先把这杯酒喝了，我们再谈能力。"',
    conflict: '规则由上位者制定，主角用对方最擅长的规则反将一军。',
    cast: '沉默攒证据的新人 + 抢功的中层 + 只看结果的大老板',
    note: '爽点要建立在真实的职场细节上：邮件、时间戳、留痕。',
    source: 'builtin',
  },
  {
    id: 'm-urban-3',
    title: '回乡开民宿',
    category: '都市',
    heat: '上升',
    tags: ['种田', '治愈', '轻创业'],
    hook: '她把城里的房子退了租，回到只剩七个老人的村子，签下那栋塌了半边的祖屋。',
    conflict: '理想生活与现金流之间的硬碰硬。',
    cast: '疲惫的归乡者 + 嘴硬心软的村支书 + 一个懂流量但不靠谱的合伙人',
    note: '用季节、吃食、手艺撑起生活质感，冲突留在现实层面。',
    source: 'builtin',
  },
  {
    id: 'm-urban-4',
    title: '全职妈妈的第二次人生',
    category: '都市',
    heat: '常青',
    tags: ['女性成长', '家庭', '情绪共鸣'],
    hook: '孩子上小学的第一天，她在家长群里看见自己被写成了「无业」。',
    conflict: '被家庭消耗掉的身份，如何一点点拿回来。',
    cast: '被低估的母亲 + 习惯性缺席的伴侣 + 一位重新点燃她的旧同事',
    note: '少写控诉，多写具体的一天：几点起、做了几件事、谁记得。',
    source: 'builtin',
  },
  {
    id: 'm-urban-5',
    title: '医馆开在写字楼下',
    category: '都市',
    heat: '常青',
    tags: ['中医', '单元剧', '群像'],
    hook: '第一个病人是个每周加班六十小时的产品经理，进门就说：医生，我没事，我只是睡不着。',
    conflict: '现代生活方式与传统治理逻辑的摩擦。',
    cast: '年轻的坐堂医生 + 一屋子各有病灶的上班族',
    note: '每章一个病人，每个病人带出一个当代焦虑切片。',
    source: 'builtin',
  },

  {
    id: 'm-fantasy-1',
    title: '苟在宗门当杂役',
    category: '玄幻',
    heat: '上升',
    tags: ['苟道流', '宗门', '轻松'],
    hook: '别人挤破头进内门，他只想在藏经阁扫一辈子地，直到发现扫帚扫过的地方会浮现失传功法。',
    conflict: '越想低调，越被推到风口。',
    cast: '怕麻烦的杂役 + 死缠烂打的天才师妹 + 早已看穿一切的老执事',
    note: '爽点在信息差：读者知道主角很强，同门不知道。',
    source: 'builtin',
  },
  {
    id: 'm-fantasy-2',
    title: '退婚之后我成了宗门天花板',
    category: '玄幻',
    heat: '常青',
    tags: ['退婚流', '打脸', '正统升级'],
    hook: '退婚书当众撕碎，他捡起地上的碎片，说了句："那这个，我留着做封条。"',
    conflict: '被否定者用实力重写评价体系。',
    cast: '被看轻的少年 + 高傲的未婚妻 + 真正识货的老怪物',
    note: '老梗要新写：把打脸对象从个人换成整个评价机制。',
    source: 'builtin',
  },
  {
    id: 'm-fantasy-3',
    title: '灵气复苏的第十年',
    category: '玄幻',
    heat: '上升',
    tags: ['现代修真', '秩序重建', '硬核设定'],
    hook: '灵气复苏十年后，高考多了一门科目叫《御剑基础》，而他是唯一没觉醒的考生。',
    conflict: '旧秩序与新能力的权力再分配。',
    cast: '无灵根的考生 + 体制内的觉醒者 + 第一批吃螃蟹的人',
    note: '设定要自洽：灵气如何影响电力、金融、军队与考试制度。',
    source: 'builtin',
  },
  {
    id: 'm-fantasy-4',
    title: '妖魔司夜行',
    category: '玄幻',
    heat: '常青',
    tags: ['志怪', '衙门', '单元探案'],
    hook: '长安城的更夫死在第七坊，尸体没有影子，手上攥着半张当票。',
    conflict: '人与妖的边界，以及律法对非人的失效。',
    cast: '沉默的司夜人 + 新来的仵作 + 一只不肯说谎的妖',
    note: '以案件推进世界观，每案收一个设定。',
    source: 'builtin',
  },

  {
    id: 'm-ancient-1',
    title: '庶女的账本',
    category: '古言',
    heat: '上升',
    tags: ['宅斗', '经商', '清醒女主'],
    hook: '嫡母克扣她母亲的嫁妆那年，她把每一笔都记在了一本只有自己能看懂的账上。',
    conflict: '用商业能力掀翻宅院的权力结构。',
    cast: '会算账的庶女 + 精于表面的嫡母 + 讲利益的商行东家',
    note: '宅斗靠细节：份例、铺面、陪嫁、账期，都是刀。',
    source: 'builtin',
  },
  {
    id: 'm-ancient-2',
    title: '替嫁给了传闻中的疯子',
    category: '古言',
    heat: '常青',
    tags: ['先婚后爱', '权谋', '反差'],
    hook: '替嫁的花轿停在王府门口，管家低声说："姑娘，进去之后，别怕他笑。"',
    conflict: '被当作棋子的两个人，如何联手把棋局掀了。',
    cast: '脑子清醒的替嫁女 + 装疯的王爷 + 真正下棋的那位',
    note: '疯是保护色，写清他为什么必须疯。',
    source: 'builtin',
  },
  {
    id: 'm-ancient-3',
    title: '女官升迁记',
    category: '古言',
    heat: '上升',
    tags: ['女官', '朝堂', '事业线'],
    hook: '她第一次进中书省，是为了替死去的父亲送一份没送完的奏疏。',
    conflict: '制度不允许她上升，而事情只有她能办。',
    cast: '熟悉律令的女官 + 欣赏她的宰辅 + 提防她的同僚',
    note: '事业线要真的办事：钱粮、刑名、河工，写具体事务。',
    source: 'builtin',
  },
  {
    id: 'm-ancient-4',
    title: '侯门主母不想争宠',
    category: '古言',
    heat: '常青',
    tags: ['宅斗', '反差', '爽点稳'],
    hook: '新婚夜，她把府里的人事、铺面、账册摊在桌上，对丈夫说："我们谈谈分工。"',
    conflict: '不按妻妾逻辑活的人，被整个后院针对。',
    cast: '业务型主母 + 意外配合的丈夫 + 看不惯她的妾室',
    note: '把「不争」写成另一种强势：她要的是管理权，不是宠爱。',
    source: 'builtin',
  },

  {
    id: 'm-romance-1',
    title: '前任是甲方',
    category: '现言',
    heat: '上升',
    tags: ['破镜重圆', '职场', '拉扯'],
    hook: '项目复盘会上，她抬头看见屏幕对面的人，是五年前把她一个人留在机场的那个。',
    conflict: '专业关系与私人旧账互相绑架。',
    cast: '能打的乙方 + 克制的甲方 + 一个什么都知道的同事',
    note: '把重逢写成合作，不是纠缠：先办事，再算账。',
    source: 'builtin',
  },
  {
    id: 'm-romance-2',
    title: '闪婚对象是楼下便利店老板',
    category: '现言',
    heat: '常青',
    tags: ['日常', '治愈', '轻甜'],
    hook: '她凌晨两点下楼买关东煮，顺口说了句"结婚算了"，对面的人把热汤推过来说："可以。"',
    conflict: '两个人都在躲各自的生活，婚姻成了暂时的避难所。',
    cast: '失眠的编辑 + 话少的店长 + 一群半夜来买东西的常客',
    note: '甜要落在具体的照顾上：热汤、留灯、记得口味。',
    source: 'builtin',
  },
  {
    id: 'm-romance-3',
    title: '双向暗恋的第十年',
    category: '现言',
    heat: '常青',
    tags: ['校园', '暗恋', '细腻'],
    hook: '同学会上有人问她当年最喜欢谁，她低头夹菜，说："成绩最好的那个。"',
    conflict: '两个人都在等对方先开口，时间在替他们做决定。',
    cast: '擅长藏心事的她 + 迟钝却记得细节的他 + 起哄的老同学',
    note: '暗恋要写错位的信息：他以为她讨厌他，她以为他有别人。',
    source: 'builtin',
  },

  {
    id: 'm-mystery-1',
    title: '规则怪谈：夜班保安',
    category: '悬疑',
    heat: '新爆',
    tags: ['规则怪谈', '无限流', '紧张感'],
    hook: '入职第一天，队长递给他一张纸：凌晨三点后，如果有人敲门说"我是你同事"，不要回答。',
    conflict: '规则互相矛盾，而违反任何一条都会死。',
    cast: '冷静的新人 + 失踪的前任保安 + 一条不完全可靠的规则',
    note: '规则要能被推理，也要留一条必须赌的缝。',
    source: 'builtin',
  },
  {
    id: 'm-mystery-2',
    title: '刑侦：无人认领的第七具',
    category: '悬疑',
    heat: '常青',
    tags: ['刑侦', '双主角', '案件链'],
    hook: '法医拉开第七个冰柜时停了两秒——死者手腕上的表，走时和他的完全一致。',
    conflict: '真相指向体系内部，查下去会失去一切。',
    cast: '偏执的刑警 + 冷静的法医 + 一个总慢半步的上级',
    note: '案件链要有清晰的证据推进：物证、时间线、口供矛盾。',
    source: 'builtin',
  },
  {
    id: 'm-mystery-3',
    title: '民俗：纸人点睛',
    category: '悬疑',
    heat: '上升',
    tags: ['民俗', '地域', '氛围'],
    hook: '扎纸匠临死前反复交代：给纸人点睛的手，不能是自己的。',
    conflict: '祖辈的手艺与现在的规矩，谁在替谁还债。',
    cast: '接手铺子的年轻人 + 守着忌讳的老人 + 一个不该出现的客人',
    note: '恐怖来自规矩而不是怪物：越守越怕，越破越灵。',
    source: 'builtin',
  },

  {
    id: 'm-scifi-1',
    title: '末世第七天开始囤货',
    category: '科幻',
    heat: '常青',
    tags: ['末世', '囤货', '生存'],
    hook: '官方通知只有一句话：请市民保持冷静。而超市的货架，在四十分钟内空了。',
    conflict: '资源有限时，善良与活下去冲突。',
    cast: '提前准备的普通人 + 邻居群 + 一个讲秩序的基层干部',
    note: '爽点来自准备充分，不是无脑强：清单、价格、路线都要真。',
    source: 'builtin',
  },
  {
    id: 'm-scifi-2',
    title: '她在同一天醒来了三十次',
    category: '科幻',
    heat: '上升',
    tags: ['时间循环', '推理', '悬疑感'],
    hook: '第七次醒来时，她发现冰箱上的便利贴换了笔迹——不是她写的。',
    conflict: '循环里还有别人，而对方不想让她出去。',
    cast: '记录一切的她 + 记忆模糊的伴侣 + 循环的制造者',
    note: '每次循环必须留下可验证的差异，让读者能一起推理。',
    source: 'builtin',
  },
  {
    id: 'm-scifi-3',
    title: '星际拓荒：第一批农人',
    category: '科幻',
    heat: '上升',
    tags: ['星际', '种田', '建设'],
    hook: '登陆舱打开的第一件事不是插旗，是测土壤 pH 值。',
    conflict: '在高科技环境里，活下去靠的仍是最基础的手艺。',
    cast: '农学博士 + 机械师 + 一个只会写报告的指挥官',
    note: '把硬核细节写成爽点：怎么造温室、怎么固氮、怎么防辐射。',
    source: 'builtin',
  },

  {
    id: 'm-history-1',
    title: '穿成县令的第一天',
    category: '历史',
    heat: '上升',
    tags: ['历史', '种田', '治理'],
    hook: '他到任时，县衙的粮仓是空的，库房账上却写着三百万石。',
    conflict: '一个外来的现代人，要在旧规则里做事而不被旧规则吃掉。',
    cast: '新县令 + 滑头的县丞 + 一群被欠了三年的百姓',
    note: '把治理写成解题：先查账，再动粮，最后动人。',
    source: 'builtin',
  },
  {
    id: 'm-history-2',
    title: '夺嫡局中的第九个皇子',
    category: '历史',
    heat: '常青',
    tags: ['权谋', '朝堂', '群像'],
    hook: '父皇病重那夜，八个兄长各有动作，只有他在御书房外跪了一整晚，什么也没做。',
    conflict: '站队是死，不站队也是死。',
    cast: '看似无害的九皇子 + 精算的谋士 + 早已下注的边将',
    note: '权谋靠信息与代价，不靠聪明：每次选择都要付账。',
    source: 'builtin',
  },
  {
    id: 'm-history-3',
    title: '大唐食肆',
    category: '历史',
    heat: '常青',
    tags: ['美食', '市井', '轻生活'],
    hook: '他在长安西市支起第一口锅，卖的是没人见过的炒菜。',
    conflict: '新东西要进旧市场，得先过行会、牙人、坊墙这三关。',
    cast: '会做菜的掌柜 + 会算账的娘子 + 一群挑剔的食客',
    note: '食物写在工序与气味上，时代感写在货币与规矩上。',
    source: 'builtin',
  },

  {
    id: 'm-media-1',
    title: '普通人的一次翻盘',
    category: '新媒体',
    heat: '常青',
    tags: ['口播', '故事', '共鸣'],
    hook: '三年前他在工地搬砖，今天他站在那栋楼的天台上签下自己的名字。',
    conflict: '不是天赋，而是被生活逼出来的一个决定。',
    cast: '一个具体的人 + 一个具体的转折点 + 一句能被记住的话',
    note: '开头三秒给结果，中段给代价，结尾给一句可转述的结论。',
    source: 'builtin',
  },
  {
    id: 'm-media-2',
    title: '信息差科普',
    category: '新媒体',
    heat: '上升',
    tags: ['干货', '反常识', '收藏向'],
    hook: '你交的物业费里，有一项几乎所有小区都没人查过。',
    conflict: '常识与规则之间的空隙，正好是内容的价值。',
    cast: '一个内行 + 一个被误导的普通人',
    note: '每篇只讲一个点，给可执行的核对方法，别堆资料。',
    source: 'builtin',
  },
  {
    id: 'm-media-3',
    title: '职场情绪切片',
    category: '新媒体',
    heat: '常青',
    tags: ['情绪共鸣', '短故事', '转发向'],
    hook: '会议室里所有人都在等她说"没问题"，她说了句"我需要两天"。',
    conflict: '个体边界与集体默契的冲突。',
    cast: '一个说了真话的人 + 一群沉默的人',
    note: '写具体的一句话和具体的一个反应，不要总结感受。',
    source: 'builtin',
  },
  {
    id: 'm-media-4',
    title: '一个小店的账本',
    category: '新媒体',
    heat: '上升',
    tags: ['纪实', '商业', '细节'],
    hook: '这家开了十一年的面馆，每天都卖完，但账上一直没有钱。',
    conflict: '看起来红火的生意，为什么活不下去。',
    cast: '老板 + 熟客 + 一张算不清的房租单',
    note: '用数字讲故事：流水、房租、人力、损耗，四行账就够。',
    source: 'builtin',
  },
]

export function loadMaterials(): Material[] {
  let stored: Material[] = []
  try {
    const raw = localStorage.getItem(CUSTOM_KEY)
    if (raw) stored = JSON.parse(raw) as Material[]
  } catch {
    stored = []
  }
  const extra = Array.isArray(stored)
    ? stored.filter((item) => item && item.id && !BUILTIN_MATERIALS.some((b) => b.id === item.id))
    : []
  return [...extra, ...BUILTIN_MATERIALS]
}

export function saveMaterials(items: Material[]): boolean {
  const extra = items.filter((item) => item.source === 'ai')
  try {
    localStorage.setItem(CUSTOM_KEY, JSON.stringify(extra))
    return true
  } catch (err) {
    console.warn('选材写入本地存储失败', err)
    return false
  }
}

export function materialToMarkdown(material: Material): string {
  return `## 选材：${material.title}

- 分类：${material.category}｜热度：${material.heat}
- 标签：${material.tags.join('、')}
- 开篇钩子：${material.hook}
- 核心冲突：${material.conflict}
- 人物组合：${material.cast}
- 写作提示：${material.note}
`
}

export function materialToInstruction(material: Material): string {
  return `请基于下面的选材写一篇 800 字左右的开篇或短文：
题材：${material.title}（${material.category}）
开篇钩子：${material.hook}
核心冲突：${material.conflict}
主要人物：${material.cast}
写作提示：${material.note}`
}

export function buildHotTopicMessages(systemPrompt: string, existing: string[]): ChatMessage[] {
  return [
    {
      role: 'system',
      content: `${systemPrompt}
你熟悉中文小说与新媒体内容的流行趋势，能判断哪些题材正在被读者追捧。`,
    },
    {
      role: 'user',
      content: `请给出 6 个当下有热度的写作题材，避开这些已有题材：${existing.slice(0, 40).join('、')}。

只输出 JSON 数组，不要任何解释、不要 Markdown 代码块。每个对象的字段与类型如下：
{"title": "题材名（8 字以内）", "category": "从 都市/玄幻/古言/现言/悬疑/科幻/历史/新媒体 中选一个", "heat": "常青 或 上升 或 新爆 或 经典", "tags": ["标签1","标签2","标签3"], "hook": "一句话开篇钩子，要具体", "conflict": "一句话核心冲突", "cast": "主要人物组合，一句话", "note": "一句写作提示"}`,
    },
  ]
}

export function parseMaterials(raw: string): Material[] {
  const cleaned = raw.replace(/```json/gi, '').replace(/```/g, '').trim()
  const start = cleaned.indexOf('[')
  const end = cleaned.lastIndexOf(']')
  if (start < 0 || end <= start) throw new Error('模型没有返回可解析的题材数据，请重试')

  let list: unknown
  try {
    list = JSON.parse(cleaned.slice(start, end + 1))
  } catch {
    throw new Error('题材数据格式不正确，请重试')
  }
  if (!Array.isArray(list)) throw new Error('题材数据格式不正确，请重试')

  const heats = ['常青', '上升', '新爆', '经典'] as const
  return list
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map((item) => {
      const heat = String(item.heat ?? '上升')
      return {
        id: uid('mat'),
        title: String(item.title ?? '未命名题材').slice(0, 20),
        category: CATEGORIES.includes(String(item.category)) ? String(item.category) : '都市',
        heat: (heats as readonly string[]).includes(heat) ? (heat as Material['heat']) : '上升',
        tags: Array.isArray(item.tags) ? item.tags.slice(0, 4).map((t) => String(t).slice(0, 10)) : [],
        hook: String(item.hook ?? ''),
        conflict: String(item.conflict ?? ''),
        cast: String(item.cast ?? ''),
        note: String(item.note ?? ''),
        source: 'ai' as const,
      }
    })
    .filter((item) => item.hook || item.conflict)
}
