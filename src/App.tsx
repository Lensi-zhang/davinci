import { useEffect, useState } from 'react'
import SettingsDialog from './components/SettingsDialog'
import StudioShell from './components/studio/StudioShell'
import { Icon } from './components/Icons'
import { useToast } from './components/ToastProvider'
import { useHashRoute } from './lib/useHashRoute'
import { loadSettings, saveSettings } from './lib/storage'
import type { Settings } from './lib/types'

export default function App() {
  const { showToast } = useToast()
  const route = useHashRoute()
  const [settings, setSettings] = useState<Settings>(() => loadSettings())
  const [settingsOpen, setSettingsOpen] = useState(false)

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme
  }, [settings.theme])

  useEffect(() => {
    saveSettings(settings)
  }, [settings])

  // 写作界面已移除：任何非工作室地址（含根路径与旧的 #/write）都回到工作室
  useEffect(() => {
    if (!window.location.hash.startsWith('#/studio')) {
      window.location.replace('#/studio')
    }
  }, [route.hash])

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">
            <Icon name="quill" size={18} />
          </span>
          <span className="brand-name">达芬奇</span>
          <span className="brand-tag">AI WRITING STUDIO</span>
        </div>

        <div className="topbar-actions">
          <button
            className="icon-btn"
            onClick={() =>
              setSettings((prev) => ({ ...prev, theme: prev.theme === 'dark' ? 'light' : 'dark' }))
            }
            title="切换主题"
          >
            <Icon name={settings.theme === 'dark' ? 'sun' : 'moon'} size={17} />
          </button>
          <button className="icon-btn" onClick={() => setSettingsOpen(true)} title="设置">
            <Icon name="settings" size={17} />
          </button>
        </div>
      </header>

      <StudioShell
        route={route}
        settings={settings}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <SettingsDialog
        open={settingsOpen}
        settings={settings}
        onClose={() => setSettingsOpen(false)}
        onSave={setSettings}
        onToast={showToast}
      />
    </div>
  )
}
