import { useRef, useState } from 'react'
import { navigate } from '../../lib/useHashRoute'
import {
  MAX_REFERENCE_CHARS,
  importReferenceFile,
  removeReference,
} from '../../lib/studio/references'
import { errorMessage, useReferences } from '../../lib/studio/store'
import { useToast } from '../ToastProvider'

export default function ReferencePage() {
  const { showToast } = useToast()
  const references = useReferences()
  const inputRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)

  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return
    setBusy(true)
    try {
      let imported = 0
      for (const file of Array.from(files)) {
        const doc = await importReferenceFile(file)
        if (doc) imported += 1
      }
      showToast(imported ? `已导入 ${imported} 份参考文本` : '文件为空，未导入')
      if (inputRef.current) inputRef.current.value = ''
    } catch (err) {
      showToast(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const remove = async (id: string, name: string) => {
    try {
      await removeReference(id)
      showToast(`已删除参考文本「${name}」`)
    } catch (err) {
      showToast(errorMessage(err))
    }
  }

  return (
    <div className="studio-page">
      <div className="studio-page-head">
        <div>
          <h1>相似度参考库</h1>
          <p>
            导入 txt 作为本地相似度参考；合规校对时与自有作品库一起比对。文本只保存在本机 IndexedDB，不上传。
          </p>
        </div>
        <div className="studio-actions">
          <button className="btn btn-outline btn-sm" onClick={() => navigate('/studio')}>
            返回概览
          </button>
        </div>
      </div>

      <section className="studio-card">
        <div className="studio-card-head">
          <h2>导入参考文本</h2>
          <span className="card-note">
            {references.data.length} 份 · 单份上限 {MAX_REFERENCE_CHARS.toLocaleString()} 字
          </span>
        </div>
        <div className="studio-row">
          <label className="field">
            <span>选择 txt 文件（可多选）</span>
            <input
              ref={inputRef}
              data-testid="ref-file"
              type="file"
              accept=".txt,text/plain"
              multiple
              disabled={busy}
              onChange={(e) => void onFiles(e.target.files)}
            />
          </label>
        </div>
        <p className="studio-hint">
          参考文本用于检查是否与已有内容重合：命中阈值会进入合规报告的「相似度」问题，可一键重写。
          旧版存在 localStorage 的参考文本会在首次打开工作室时自动迁移到这里。
        </p>
      </section>

      <section className="studio-card">
        <div className="studio-card-head">
          <h2>参考库列表</h2>
          <span className="card-note">只与自有作品和这些文本比对，不做任何联网检索</span>
        </div>
        {references.error && <div className="error-box">{references.error}</div>}
        {references.data.length === 0 ? (
          <div className="studio-empty">还没有参考文本。导入 txt 后，下次合规校对会参与相似度比对。</div>
        ) : (
          <table className="studio-table">
            <thead>
              <tr>
                <th>名称</th>
                <th>字数</th>
                <th>导入时间</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {references.data.map((doc, index) => (
                <tr key={doc.id} data-testid="ref-row">
                  <td>{doc.name}</td>
                  <td>{doc.chars.toLocaleString()}</td>
                  <td>{new Date(doc.addedAt).toLocaleString()}</td>
                  <td>
                    <button
                      className="btn btn-outline btn-sm"
                      data-testid={`ref-delete-${index}`}
                      onClick={() => void remove(doc.id, doc.name)}
                    >
                      删除
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  )
}
