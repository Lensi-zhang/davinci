/** 是否运行在 Tauri 桌面壳中 */
export const isTauri =
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
