import { useSyncExternalStore } from 'react'

// Light, Dark, or System (follow the device, the default). Kept in this browser. The choice becomes
// data-theme on <html>, which src/styles/tokens.css reads; System has no data-theme, so the
// device's own setting decides. public/theme.js sets it first when the page loads.
export const themes = ['system', 'light', 'dark'] as const
export type Theme = typeof themes[number]
export const themeKey = 'credit-book.theme'

const listeners = new Set<() => void>()
const known = (value: unknown): Theme => themes.find((theme) => theme === value) ?? 'system'

function read(): Theme {
  try { return known(localStorage.getItem(themeKey)) } catch { return 'system' }
}
let current: Theme = typeof localStorage === 'undefined' ? 'system' : read()

function apply(theme: Theme) {
  current = theme
  if (theme === 'system') delete document.documentElement.dataset.theme
  else document.documentElement.dataset.theme = theme
  for (const listener of listeners) listener()
}

export function setTheme(theme: Theme) {
  try { localStorage.setItem(themeKey, theme) } catch { /* private mode: kept until reload */ }
  apply(theme)
}

/** Exported for the tests; screens use useTheme. */
export const currentTheme = () => current

// Chosen in another tab: this one follows.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => { if (event.key === themeKey || event.key === null) apply(read()) })
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export const useTheme = () => useSyncExternalStore(subscribe, currentTheme)
