/** 是否运行在 Tauri 桌面壳中 */
export const isTauri =
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

export type SaveFileResult = { ok: boolean; canceled?: boolean; path?: string }

export type OpenFileResult = {
  ok: boolean
  canceled?: boolean
  name?: string
  path?: string
  text?: string
}

function baseName(path: string): string {
  const parts = path.split(/[\\/]/)
  return parts[parts.length - 1] || path
}

/** Web 模式：Blob + a[download]，与旧导出行为一致 */
function webDownload(name: string, text: string): void {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  URL.revokeObjectURL(url)
}

/**
 * 保存文本文件。
 * 桌面端走系统保存对话框 + Rust 写文件命令；Web 模式退回 Blob 下载。
 */
export async function saveTextFile(input: {
  name: string
  text: string
  extensions?: string[]
}): Promise<SaveFileResult> {
  const extensions = input.extensions ?? ['txt']
  if (!isTauri) {
    webDownload(input.name, input.text)
    return { ok: true, path: input.name }
  }

  const [{ save }, { invoke }] = await Promise.all([
    import('@tauri-apps/plugin-dialog'),
    import('@tauri-apps/api/core'),
  ])
  let path = await save({
    defaultPath: input.name,
    filters: [{ name: extensions.join(' / ').toUpperCase(), extensions }],
  })
  if (!path) return { ok: false, canceled: true }
  // 部分平台不会按过滤器自动补后缀
  if (!/\.[a-z0-9]+$/i.test(path)) path = `${path}.${extensions[0]}`
  await invoke('write_text_file', { path, contents: input.text })
  return { ok: true, path }
}

/**
 * 打开文本文件。
 * 桌面端走系统打开对话框 + Rust 读文件命令；Web 模式用隐藏的 input[type=file]。
 */
export async function openTextFile(input: {
  extensions?: string[]
} = {}): Promise<OpenFileResult> {
  const extensions = input.extensions ?? ['json', 'txt']
  if (!isTauri) {
    return new Promise<OpenFileResult>((resolve) => {
      const picker = document.createElement('input')
      picker.type = 'file'
      picker.accept = extensions.map((ext) => `.${ext}`).join(',')
      picker.style.display = 'none'
      document.body.appendChild(picker)
      picker.addEventListener('change', () => {
        const file = picker.files?.[0]
        picker.remove()
        if (!file) {
          resolve({ ok: false, canceled: true })
          return
        }
        file
          .text()
          .then((text) => resolve({ ok: true, name: file.name, text }))
          .catch(() => resolve({ ok: false, canceled: false }))
      })
      picker.addEventListener('cancel', () => {
        picker.remove()
        resolve({ ok: false, canceled: true })
      })
      picker.click()
    })
  }

  const [{ open }, { invoke }] = await Promise.all([
    import('@tauri-apps/plugin-dialog'),
    import('@tauri-apps/api/core'),
  ])
  const selected = await open({
    multiple: false,
    directory: false,
    filters: [{ name: extensions.join(' / ').toUpperCase(), extensions }],
  })
  const path = typeof selected === 'string' ? selected : null
  if (!path) return { ok: false, canceled: true }
  const text = await invoke<string>('read_text_file', { path })
  return { ok: true, path, name: baseName(path), text }
}

/** 桌面端本地数据目录（WebView 的 IndexedDB 所在位置）；Web 模式返回 null */
export async function getDataDir(): Promise<string | null> {
  if (!isTauri) return null
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke<string>('data_dir')
}
