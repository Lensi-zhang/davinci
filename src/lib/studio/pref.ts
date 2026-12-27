/** 工作室偏好：体积极小，留在 localStorage（位置、导出选项、参考文本库） */
const PREF_KEY = 'davinci.studio.pref.v1'

export type ReferenceText = {
  id: string
  name: string
  text: string
  addedAt: number
}

export type StudioPref = {
  exportIncludeAiDisclosure: boolean
  exportIncludeAiMetadata: boolean
  exportOneSentencePerLine: boolean
  referenceTexts: ReferenceText[]
}

export const defaultPref: StudioPref = {
  exportIncludeAiDisclosure: true,
  exportIncludeAiMetadata: true,
  exportOneSentencePerLine: true,
  referenceTexts: [],
}

export function loadPref(): StudioPref {
  try {
    const raw = localStorage.getItem(PREF_KEY)
    if (!raw) return { ...defaultPref }
    const parsed = JSON.parse(raw) as Partial<StudioPref>
    return {
      exportIncludeAiDisclosure:
        typeof parsed.exportIncludeAiDisclosure === 'boolean'
          ? parsed.exportIncludeAiDisclosure
          : defaultPref.exportIncludeAiDisclosure,
      exportIncludeAiMetadata:
        typeof parsed.exportIncludeAiMetadata === 'boolean'
          ? parsed.exportIncludeAiMetadata
          : defaultPref.exportIncludeAiMetadata,
      exportOneSentencePerLine:
        typeof parsed.exportOneSentencePerLine === 'boolean'
          ? parsed.exportOneSentencePerLine
          : defaultPref.exportOneSentencePerLine,
      referenceTexts: Array.isArray(parsed.referenceTexts)
        ? parsed.referenceTexts.filter((item) => item && typeof item.text === 'string')
        : [],
    }
  } catch {
    return { ...defaultPref }
  }
}

export function savePref(pref: StudioPref): boolean {
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify(pref))
    return true
  } catch (err) {
    console.warn('工作室偏好写入失败', err)
    return false
  }
}
