import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { ToastProvider } from './components/ToastProvider'
import { purgeLegacyWritingData } from './lib/storage'
import './styles.css'

// 写作界面已移除：启动时一次性清掉旧长文留下的本地键
purgeLegacyWritingData()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ToastProvider>
      <App />
    </ToastProvider>
  </StrictMode>,
)
