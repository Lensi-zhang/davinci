import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { version } from './package.json'

const runtime = globalThis as { process?: { platform?: string } }
const isWindows = runtime.process?.platform === 'win32'

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  envPrefix: ['VITE_', 'TAURI_'],
  define: {
    __APP_VERSION__: JSON.stringify(version),
  },
  server: {
    port: 5177,
    strictPort: true,
    watch: {
      // 桌面端编译产物与源码无关，监听它们会耗尽文件句柄（ENOSPC）
      ignored: ['**/src-tauri/**'],
    },
    proxy: {
      '/api': 'http://localhost:5178',
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    // Tauri 的 WebView：Windows 用 Chromium，Linux/macOS 用 WebKit
    target: isWindows ? 'chrome105' : 'safari13',
  },
})
